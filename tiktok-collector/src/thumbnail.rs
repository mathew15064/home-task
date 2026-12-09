//! Cache only known video cover images, converting HEIC to browser-compatible JPEG.
use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    io::Read,
    path::Path,
    process::{Command, Stdio},
};

const MAX_BYTES: u64 = 2 * 1024 * 1024;
const CACHE: &str = "data/thumbnails";

fn allowed_url(url: &str) -> bool {
    let Some((host, _)) = url.strip_prefix("https://").and_then(|s| s.split_once('/')) else {
        return false;
    };
    !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        && (host.ends_with(".tiktokcdn-us.com") || host.ends_with(".tiktokcdn.com"))
        && !url
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
}

fn image_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    }
}

fn read_image(path: &Path) -> Result<Vec<u8>, &'static str> {
    let file = fs::File::open(path).map_err(|_| "Thumbnail unavailable")?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Thumbnail read failed")?;
    if bytes.len() as u64 > MAX_BYTES || bytes.is_empty() {
        return Err("Thumbnail size invalid");
    }
    Ok(bytes)
}

pub fn load(id: &str, url: &str) -> Result<(&'static str, Vec<u8>), &'static str> {
    if !(15..=30).contains(&id.len())
        || !id.bytes().all(|b| b.is_ascii_digit())
        || !allowed_url(url)
    {
        return Err("Thumbnail URL not supported");
    }
    fs::create_dir_all(CACHE).map_err(|_| "Thumbnail cache unavailable")?;
    let mut hash = DefaultHasher::new();
    url.hash(&mut hash);
    let cached = Path::new(CACHE).join(format!("{id}-{:016x}.img", hash.finish()));
    if let Ok(bytes) = read_image(&cached) {
        if let Some(mime) = image_type(&bytes) {
            return Ok((mime, bytes));
        }
    }

    let dir =
        tempfile::tempdir_in(CACHE).map_err(|_| "Thumbnail temporary directory unavailable")?;
    let input = dir.path().join("cover.heic");
    let output = dir.path().join("cover.jpg");
    let response = Command::new("/usr/bin/curl")
        .args([
            "--disable",
            "--proto",
            "=https",
            "--noproxy",
            "*",
            "--globoff",
            "--silent",
            "--fail",
            "--connect-timeout",
            "5",
            "--max-time",
            "10",
            "--max-filesize",
            "2097152",
            "--write-out",
            "%{http_code}",
            "--output",
        ])
        .arg(&input)
        .arg("--")
        .arg(url)
        .env_remove("MONID_API_KEY")
        .stderr(Stdio::null())
        .output()
        .map_err(|_| "Thumbnail download failed")?;
    if !response.status.success() || response.stdout != b"200" {
        return Err("Thumbnail download failed");
    }
    let original = read_image(&input)?;
    let (mime, bytes, file) = if let Some(mime) = image_type(&original) {
        (mime, original, input)
    } else {
        // Only decode ISO BMFF/HEIF images, with libheif security limits enabled.
        if original.get(4..8) != Some(b"ftyp") {
            return Err("Unsupported thumbnail format");
        }
        let status = Command::new("/usr/bin/timeout")
            .args([
                "--kill-after=2s",
                "10s",
                "/usr/bin/heif-dec",
                "--quiet",
                "--codec-threads",
                "1",
                "-q",
                "82",
            ])
            .arg(&input)
            .arg(&output)
            .env_remove("MONID_API_KEY")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|_| "Thumbnail conversion failed")?;
        if !status.success() {
            return Err("Thumbnail conversion failed");
        }
        let bytes = read_image(&output)?;
        if image_type(&bytes) != Some("image/jpeg") {
            return Err("Thumbnail conversion invalid");
        }
        ("image/jpeg", bytes, output)
    };
    fs::rename(file, cached).map_err(|_| "Thumbnail cache write failed")?;
    Ok((mime, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_https_tiktok_cdn_images() {
        assert!(allowed_url(
            "https://p19-common-sign.tiktokcdn-us.com/cover?sig=1"
        ));
        assert!(allowed_url("https://p16.tiktokcdn.com/cover"));
        for bad in [
            "http://p19.tiktokcdn.com/cover",
            "https://tiktokcdn.com.evil.test/cover",
            "https://evil.tiktokcdn.com@127.0.0.1/cover",
            "https://p19.tiktokcdn.com:123/cover",
            "https://p19.tiktokcdn.com\\@localhost/cover",
            "https://127.0.0.1/cover",
        ] {
            assert!(!allowed_url(bad));
        }
        assert_eq!(image_type(b"\xff\xd8\xff"), Some("image/jpeg"));
        assert_eq!(image_type(b"<html>"), None);
    }
}
