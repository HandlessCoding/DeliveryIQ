"use strict";

const {replay, ReplayRequestError} = require("../lib/replay");

module.exports = function handleReplay(request, response) {
  function send(status, body) {
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.end(JSON.stringify(body));
  }

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return send(405, {error: {code: "method_not_allowed", message: "Use GET for replay."}});
  }
  if (typeof request.url !== "string" || Buffer.byteLength(request.url) > 1024) {
    return send(414, {error: {code: "url_too_long", message: "Use a replay URL of at most 1024 bytes."}});
  }
  try {
    const {searchParams} = new URL(request.url, "http://localhost");
    return send(200, replay(searchParams));
  } catch (error) {
    if (error instanceof ReplayRequestError) {
      const {status, code, message, field} = error;
      return send(status, {error: {code, message, field}});
    }
    return send(500, {error: {code: "replay_unavailable", message: "Replay data is temporarily unavailable."}});
  }
};
