/**
 * Task-management route table — MOUNT ONLY.
 *
 * This file deliberately contains no filesystem access and no business logic.
 * It maps HTTP verbs + paths onto controller functions from the documented layering:
 *
 *     routes.js  →  controllers/task.controller.js  →  services/task.service.js
 *
 * All routes are mounted by server.js under the prefix `/api/tasks`.
 */
const express = require('express');
const controller = require('./controllers/task.controller');

const router = express.Router();

// --- metadata: types / statuses / priorities ---
router.get('/meta', controller.getMeta);
router.post('/meta/:type', controller.addMetaItem);
router.put('/meta/:type/:id', controller.updateMetaItem);
router.delete('/meta/:type/:id', controller.deleteMetaItem);

// --- task items ---
router.get('/items', controller.getItems);
router.get('/items/:id', controller.getItem);
router.post('/items', controller.createItem);
router.put('/items/:id', controller.updateItem);
router.patch('/items/:id', controller.patchItem);
router.delete('/items/:id', controller.deleteItem);

module.exports = router;
