//! Monid free metadata client and explicitly bounded live POC.
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    os::unix::fs::MetadataExt,
    process::{Command, Stdio},
};

const KEY_FILE: &str = "/root/.config/tiktok-collector/monid.key";
pub(crate) const REQUIRED: [&str; 3] = [
    "/free/tiktok/search",
    "/free/tiktok/video",
    "/free/tiktok/comments",
];
const OPTIONAL: [&str; 2] = ["/free/tiktok/replies", "/free/tiktok/comment-replies"];

pub(crate) fn load_key() -> Result<String, &'static str> {
    let key = match std::env::var("MONID_API_KEY") {
        Ok(value) if !value.trim().is_empty() => value,
        _ => {
            let metadata =
                fs::symlink_metadata(KEY_FILE).map_err(|_| "Monid key not configured")?;
            if !metadata.is_file()
                || metadata.uid() != 0
                || metadata.mode() & 0o077 != 0
                || metadata.len() > 1024
            {
                return Err("Key file must be a root-owned private regular file");
            }
            fs::read_to_string(KEY_FILE).map_err(|_| "Cannot read Monid key file")?
        }
    };
    let key = key.trim();
    if !key.starts_with("monid_")
        || key.len() > 1024
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid Monid key format");
    }
    Ok(key.to_owned())
}

#[derive(Clone, Copy)]
pub(crate) enum MetadataRoute {
    Discover,
    Inspect,
    Run,
    ReadRun,
}

impl MetadataRoute {
    fn url(self) -> &'static str {
        match self {
            Self::Discover => "https://api.monid.ai/v1/discover",
            Self::Inspect => "https://api.monid.ai/v1/inspect",
            Self::Run => "https://api.monid.ai/v1/run",
            Self::ReadRun => "https://api.monid.ai/v1/runs/",
        }
    }
}

// curl reads the authorization header and JSON body through stdin, not argv.
fn curl_quote(s: &str) -> String {
    format!(
        "\"{}\"",
        s.replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', "\\n")
            .replace('\r', "\\r")
            .replace('\t', "\\t")
    )
}

pub(crate) fn post(key: &str, route: MetadataRoute, body: Value) -> Result<Value, String> {
    let read = matches!(route, MetadataRoute::ReadRun);
    let url = if read {
        let id = body["runId"]
            .as_str()
            .filter(|s| {
                s.len() == 26
                    && s.bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            })
            .ok_or("Invalid run ID")?;
        format!("{}{id}", route.url())
    } else {
        route.url().to_owned()
    };
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "--disable",
            "--config",
            "-",
            "--proto",
            "=https",
            "--noproxy",
            "*",
            "--silent",
            "--connect-timeout",
            "10",
            "--max-time",
            "60",
            "--max-filesize",
            "1048576",
            "--request",
            if read { "GET" } else { "POST" },
            "--write-out",
            "\n%{http_code}",
            &url,
        ])
        .env_remove("MONID_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Cannot start curl".to_owned())?;
    let mut config = format!(
        "header = {}\nheader = \"Content-Type: application/json\"\n",
        curl_quote(&format!("Authorization: Bearer {key}"))
    );
    if !read {
        config.push_str(&format!(
            "data-binary = {}\n",
            curl_quote(&body.to_string())
        ));
    }
    let mut stdin = child.stdin.take().expect("piped stdin");
    if stdin.write_all(config.as_bytes()).is_err() {
        drop(stdin);
        let _ = child.kill();
        let _ = child.wait();
        return Err("Cannot send curl request".into());
    }
    drop(stdin);
    let output = child
        .wait_with_output()
        .map_err(|_| "Cannot read curl response".to_owned())?;
    if !output.status.success() {
        return Err(format!(
            "Transport failed (curl exit {:?})",
            output.status.code()
        ));
    }
    let raw = String::from_utf8(output.stdout).map_err(|_| "Non-UTF-8 response".to_owned())?;
    let (body, status) = raw.rsplit_once('\n').ok_or("Missing HTTP status")?;
    if status != "200" {
        return Err(format!("Monid HTTP {status}; no retry"));
    }
    if body.len() > 1048576 {
        return Err("Response too large".into());
    }
    serde_json::from_str(body).map_err(|_| "Invalid Monid JSON".into())
}

fn zero_price(value: &Value) -> bool {
    let price = &value["price"];
    price["type"].as_str() == Some("PER_CALL")
        && (money_zero(&price["amount"])
            || (price["amount"].as_f64() == Some(0.0) && price["currency"].as_str() == Some("USD")))
        && price.as_object().is_some_and(|p| {
            p.keys()
                .all(|k| ["type", "amount", "currency", "flatFee"].contains(&k.as_str()))
        })
        && match price.get("flatFee") {
            Some(v) => v.is_null() || money_zero(v) || v.as_f64() == Some(0.0),
            None => true,
        }
}

pub(crate) fn is_free_tool(value: &Value) -> bool {
    let endpoint = value["endpoint"].as_str().unwrap_or("");
    let provider = value["provider"].as_str().unwrap_or("");
    value["providerName"].as_str() == Some("Simple Free Tools")
        && provider == "sft"
        && REQUIRED
            .iter()
            .chain(OPTIONAL.iter())
            .any(|p| *p == endpoint)
        && zero_price(value)
}

fn qualify(
    mut request: impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
) -> Result<Value, String> {
    let mut candidates = BTreeMap::<String, Value>::new();
    let mut attempts = 0;
    for query in [
        "TikTok search videos keyword",
        "TikTok video details comments free",
        "Simple Free Tools TikTok comment replies",
    ] {
        attempts += 1;
        let response = request(MetadataRoute::Discover, json!({"query": query, "limit":20}))?;
        let results = response["results"]
            .as_array()
            .ok_or("Missing discovery results")?;
        for result in results.iter().filter(|v| is_free_tool(v)) {
            let endpoint = result["endpoint"].as_str().unwrap().to_owned();
            if let Some(previous) = candidates.get(&endpoint) {
                if previous["provider"] != result["provider"] {
                    return Err("Conflicting free provider slugs".into());
                }
            }
            candidates.insert(endpoint, result.clone());
        }
    }
    let mut inspected = BTreeMap::new();
    for (endpoint, item) in &candidates {
        attempts += 1;
        let response = request(
            MetadataRoute::Inspect,
            json!({"provider":item["provider"],"endpoint":endpoint}),
        )?;
        if !is_free_tool(&response)
            || response["provider"] != item["provider"]
            || response["endpoint"].as_str() != Some(endpoint.as_str())
        {
            return Err("Inspect identity or zero-price verification failed".into());
        }
        inspected.insert(
            endpoint.clone(),
            json!({
                "provider": response["provider"], "providerName": response["providerName"],
                "endpoint": endpoint, "price": response["price"],
                "inputSchema": response["input"]["body"], "outputSchema": response["outputSchema"],
                "description": response["description"], "summary": response["summary"],
                "notes": response["notes"], "docUrl": response["docUrl"]
            }),
        );
    }
    let missing: Vec<_> = REQUIRED
        .iter()
        .filter(|p| {
            !inspected
                .get(**p)
                .is_some_and(|v| v["inputSchema"].is_object())
        })
        .copied()
        .collect();
    let replies_found = OPTIONAL.iter().any(|p| inspected.contains_key(*p));
    Ok(
        json!({"mode":"metadata_only","data_runs":0,"metadata_requests":attempts,
        "required_schema_ready":missing.is_empty(),"missing_or_unspecified":missing,
        "free_reply_endpoint_found":replies_found,"endpoints":inspected,
        "note":"No live output or pagination verified; inspect schema and notes before implementing mapping."}),
    )
}

pub fn inspect() -> Result<bool, String> {
    let key = load_key().map_err(str::to_owned)?;
    let report = qualify(|route, body| post(&key, route, body))?;
    let ready = report["required_schema_ready"].as_bool() == Some(true);
    let rendered = serde_json::to_string_pretty(&report).map_err(|_| "Cannot encode report")?;
    println!("{}", rendered.replace(&key, "[REDACTED]"));
    Ok(ready)
}

fn money_zero(value: &Value) -> bool {
    value["value"].as_f64() == Some(0.0) && value["currency"].as_str() == Some("USD")
}

fn billing_zero(billing: &Value) -> bool {
    money_zero(&billing["reportedCost"])
        && billing
            .as_object()
            .is_some_and(|b| b.values().all(money_zero))
}

fn run_body(endpoint: &str, body: Value) -> Value {
    json!({"provider":"sft","endpoint":endpoint,"input":{"body":body}})
}

fn run_once(
    request: &mut impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
    observe: &mut impl FnMut(Value),
    calls: &mut usize,
    endpoint: &str,
    body: Value,
) -> Result<Value, String> {
    if *calls >= 3 || !REQUIRED.contains(&endpoint) {
        return Err("POC request budget or endpoint guard".into());
    }
    *calls += 1;
    observe(json!({"phase":"attempt","attempt":*calls,"endpoint":endpoint}));
    verified_run(request, observe, endpoint, body)
}

// Shared by POC and SQLite collector. Callers enforce their own request budgets.
pub(crate) fn verified_run(
    request: &mut impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
    observe: &mut impl FnMut(Value),
    endpoint: &str,
    body: Value,
) -> Result<Value, String> {
    if !REQUIRED.contains(&endpoint) {
        return Err("Endpoint not allowlisted".into());
    }
    let result = request(MetadataRoute::Run, run_body(endpoint, body))?;
    let output = &result["output"];
    observe(json!({"phase":"result","endpoint":endpoint,
        "runId":result["runId"],"status":result["status"],"provider_http":result["providerResponse"]["httpStatus"],
        "price":result["price"],"billing":result["billing"],"resultCount":result["resultCount"],
        "output_shape":shape(output, 0)}));
    if result["provider"] != "sft"
        || result["endpoint"] != endpoint
        || !zero_price(&result)
        || !billing_zero(&result["billing"])
    {
        return Err("Run identity, price or zero billing not verified; stopped".into());
    }
    if result["status"] != "COMPLETED"
        || result["providerResponse"]["httpStatus"].as_u64() != Some(200)
    {
        return Err("Provider did not return completed HTTP 200; stopped".into());
    }
    let run_id = result["runId"].as_str().ok_or("Missing run ID")?;
    let stored = request(MetadataRoute::ReadRun, json!({"runId":run_id}))?;
    verify_stored(&stored, run_id, endpoint)?;
    observe(
        json!({"phase":"actual_cost_verified","endpoint":endpoint,"runId":run_id,"cost":stored["cost"]}),
    );
    Ok(output.clone())
}

fn verify_stored(stored: &Value, id: &str, endpoint: &str) -> Result<(), String> {
    if stored["runId"] != id
        || stored["provider"] != "sft"
        || stored["endpoint"] != endpoint
        || stored["status"] != "COMPLETED"
        || stored["providerResponse"]["httpStatus"].as_u64() != Some(200)
        || !zero_price(stored)
        || !money_zero(&stored["cost"])
    {
        return Err("Stored run identity, status or actual cost not verified".into());
    }
    Ok(())
}

fn poc_with(
    resume: Option<&str>,
    mut request: impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
    mut observe: impl FnMut(Value),
) -> Result<(), String> {
    for endpoint in REQUIRED {
        let info = request(
            MetadataRoute::Inspect,
            json!({"provider":"sft","endpoint":endpoint}),
        )?;
        if !is_free_tool(&info)
            || info["endpoint"] != endpoint
            || !info["input"]["body"].is_object()
        {
            return Err("Preflight: missing schema or non-free endpoint".into());
        }
        observe(json!({"phase":"preflight","endpoint":endpoint,"price":info["price"]}));
    }

    let (mut calls, search) = if let Some(id) = resume {
        let stored = request(MetadataRoute::ReadRun, json!({"runId":id}))?;
        verify_stored(&stored, id, REQUIRED[0])?;
        if stored["input"]["body"] != json!({"query":"kem chống nắng","limit":3}) {
            return Err("Stored search input mismatch".into());
        }
        observe(
            json!({"phase":"search_reused","runId":id,"cost":stored["cost"],"new_search_calls":0}),
        );
        (1, stored["output"].clone())
    } else {
        let mut calls = 0;
        let search = run_once(
            &mut request,
            &mut observe,
            &mut calls,
            REQUIRED[0],
            json!({"query":"kem chống nắng","limit":3}),
        )?;
        (calls, search)
    };
    let videos = items(&search, "videos")?;
    if videos.is_empty() || videos.len() > 3 {
        return Err("Search empty or exceeds requested limit".into());
    }
    let id = video_id(&videos[0])?;
    observe(
        json!({"phase":"search_verified","count":videos.len(),"selected_video_id":id,
        "sample":video_sample(&videos[0])}),
    );
    let detail = run_once(
        &mut request,
        &mut observe,
        &mut calls,
        REQUIRED[1],
        json!({"video":id}),
    )?;
    let video = detail.get("video").unwrap_or(&detail);
    if video_id(video)? != id {
        return Err("Video detail identity mismatch".into());
    }
    observe(json!({"phase":"video_verified","sample":video_sample(video)}));
    let comments = run_once(
        &mut request,
        &mut observe,
        &mut calls,
        REQUIRED[2],
        json!({"video":id,"limit":5}),
    )?;
    let list = items(&comments, "comments")?;
    if list.len() > 5 {
        return Err("Comments exceed requested limit".into());
    }
    let mut ids = std::collections::HashSet::new();
    for c in list {
        let cid = c["id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("Missing string comment ID")?;
        if !ids.insert(cid) {
            return Err("Duplicate comment ID".into());
        }
        if !c["text"].is_string() {
            return Err("Missing comment text".into());
        }
    }
    observe(json!({"phase":"comments_verified","count":list.len(),
        "replies_field_types":list.iter().map(|c| shape(&c["replies"],0)).collect::<Vec<_>>(),
        "reply_content_verified":false}));
    Ok(())
}

fn items<'a>(output: &'a Value, name: &str) -> Result<&'a Vec<Value>, String> {
    output
        .as_array()
        .or_else(|| output.get(name).and_then(Value::as_array))
        .ok_or_else(|| format!("Unknown {name} output layout; inspect shape before mapping"))
}

pub(crate) fn video_id(video: &Value) -> Result<&str, String> {
    video["id"]
        .as_str()
        .filter(|id| (15..=30).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()))
        .ok_or_else(|| "Missing valid string video ID".into())
}

fn video_sample(video: &Value) -> Value {
    json!({"id":video["id"],"text":video["text"].as_str().map(|s|s.chars().take(160).collect::<String>()),
        "views":video["views"],"likes":video["likes"],"comments":video["comments"],"shares":video["shares"]})
}

fn shape(value: &Value, depth: usize) -> Value {
    match value {
        Value::Object(map) if depth < 4 => Value::Object(
            map.iter()
                .take(40)
                .map(|(k, v)| (k.clone(), shape(v, depth + 1)))
                .collect(),
        ),
        Value::Array(items) if depth < 4 => {
            json!({"type":"array","length":items.len(),"first":items.first().map(|v|shape(v,depth+1))})
        }
        Value::Object(_) => json!("object"),
        Value::Array(_) => json!("array"),
        Value::String(_) => json!("string"),
        Value::Number(_) => json!("number"),
        Value::Bool(_) => json!("boolean"),
        Value::Null => json!("null"),
    }
}

pub fn live_poc(resume: Option<&str>) -> Result<(), String> {
    let key = load_key().map_err(str::to_owned)?;
    poc_with(
        resume,
        |route, body| post(&key, route, body),
        |event| {
            println!("{}", event.to_string().replace(&key, "[REDACTED]"));
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool(endpoint: &str) -> Value {
        json!({"provider":"sft","providerName":"Simple Free Tools","endpoint":endpoint,
            "price":{"type":"PER_CALL","amount":{"value":0,"currency":"USD"}},
            "input":{"body":{"type":"object","properties":{}}}})
    }

    #[test]
    fn billing_requires_reported_zero_and_rejects_any_nonzero() {
        let zero = json!({"value":0,"currency":"USD","unit":"MICRO_DOLLAR"});
        assert!(billing_zero(&json!({"reportedCost":zero})));
        assert!(!billing_zero(&json!({})));
        assert!(!billing_zero(
            &json!({"reportedCost":zero,"actualCost":{"value":1,"currency":"USD"}})
        ));
    }

    #[test]
    fn stored_run_requires_actual_zero() {
        let mut v = tool(REQUIRED[0]);
        v["runId"] = json!("test");
        v["status"] = json!("COMPLETED");
        v["providerResponse"] = json!({"httpStatus":200});
        assert!(verify_stored(&v, "test", REQUIRED[0]).is_err());
        v["cost"] = json!({"value":0,"currency":"USD"});
        assert!(verify_stored(&v, "test", REQUIRED[0]).is_ok());
        v["cost"]["value"] = json!(0.01);
        assert!(verify_stored(&v, "test", REQUIRED[0]).is_err());
    }

    #[test]
    fn paid_and_missing_price_are_rejected() {
        let mut t = tool(REQUIRED[0]);
        assert!(is_free_tool(&t));
        t["price"]["amount"]["value"] = json!(0.001);
        assert!(!is_free_tool(&t));
        t["price"]["amount"]["value"] = Value::Null;
        assert!(!is_free_tool(&t));
        t["price"]["amount"]["value"] = json!(0);
        t["price"]["flatFee"] = json!(0.001);
        assert!(!is_free_tool(&t));
        t["price"]["flatFee"] = Value::Null;
        t["providerName"] = json!("Other Provider");
        assert!(!is_free_tool(&t));
    }

    #[test]
    fn qualify_inspects_only_free_allowlisted_tools() {
        let mut calls = 0;
        let result = qualify(|route, body| {
            calls += 1;
            match route {
                MetadataRoute::Discover => {
                    let mut tools: Vec<_> = REQUIRED.iter().map(|p| tool(p)).collect();
                    let mut paid = tool(OPTIONAL[0]);
                    paid["price"]["amount"]["value"] = json!(0.1);
                    tools.push(paid);
                    Ok(json!({"results":tools}))
                }
                MetadataRoute::Run | MetadataRoute::ReadRun => panic!("unexpected data call"),
                MetadataRoute::Inspect => {
                    let ep = body["endpoint"].as_str().unwrap();
                    assert!(REQUIRED.contains(&ep));
                    Ok(tool(ep))
                }
            }
        })
        .unwrap();
        assert_eq!(calls, 6);
        assert_eq!(result["required_schema_ready"], true);
        assert_eq!(result["free_reply_endpoint_found"], false);
        assert_eq!(result["data_runs"], 0);
    }

    #[test]
    fn price_change_fails_closed() {
        let result = qualify(|route, _| match route {
            MetadataRoute::Run | MetadataRoute::ReadRun => panic!("unexpected data call"),
            MetadataRoute::Discover => Ok(json!({"results":[tool(REQUIRED[0])]})),
            MetadataRoute::Inspect => {
                let mut paid = tool(REQUIRED[0]);
                paid["price"]["amount"]["value"] = json!(0.01);
                Ok(paid)
            }
        });
        assert!(result.is_err());
    }

    #[test]
    fn missing_schema_is_not_ready() {
        let result = qualify(|route, _| match route {
            MetadataRoute::Run | MetadataRoute::ReadRun => panic!("unexpected data call"),
            MetadataRoute::Discover => Ok(json!({"results":[tool(REQUIRED[0])]})),
            MetadataRoute::Inspect => {
                let mut t = tool(REQUIRED[0]);
                t["input"]["body"] = Value::Null;
                Ok(t)
            }
        })
        .unwrap();
        assert_eq!(result["required_schema_ready"], false);
        assert_eq!(
            result["missing_or_unspecified"].as_array().unwrap().len(),
            3
        );
    }

    #[test]
    fn config_escapes_json_and_line_breaks() {
        assert_eq!(curl_quote("a\"b\\c\n"), "\"a\\\"b\\\\c\\n\"");
    }
}
