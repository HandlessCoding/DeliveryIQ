"use strict";

const {createHash} = require("node:crypto");
const {readFileSync} = require("node:fs");
const path = require("node:path");

const VERSION = "1";
const DEFAULTS = Object.freeze({date: "2018-03-06", state: "RJ", delay: 8, duplicates: 50, step: 0});
const FIELDS = new Set(Object.keys(DEFAULTS));
const HOUR = 60 * 60 * 1000;
const MAX_STEP = 11;
const PREFIX = "window.DELIVERY_OPS = ";
let fixture;

class ReplayRequestError extends Error {
  constructor(code, message, field, status = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
  }
}

function loadFixture() {
  if (!fixture) {
    const raw = readFileSync(path.join(__dirname, "../dist/ops-data.js"), "utf8");
    const wrapper = raw.trim();
    if (!wrapper.startsWith(PREFIX) || !wrapper.endsWith(";")) {
      throw new Error("Unexpected public aggregate fixture format.");
    }
    const {daily} = JSON.parse(wrapper.slice(PREFIX.length, -1));
    if (!daily || typeof daily !== "object" || Array.isArray(daily)) {
      throw new Error("The public aggregate fixture has no daily cohorts.");
    }
    fixture = {daily, sourceFingerprint: createHash("sha256").update(raw).digest("hex")};
  }
  return fixture;
}

function readSettings(searchParams) {
  const cases = {...DEFAULTS};
  const seen = new Set();
  for (const [key, value] of searchParams) {
    if (!FIELDS.has(key)) throw new ReplayRequestError("unknown_parameter", "Unknown replay parameter.", key);
    if (seen.has(key)) throw new ReplayRequestError("repeated_parameter", "Send each replay parameter only once.", key);
    seen.add(key);
    cases[key] = value;
  }
  const {date, state} = cases;
  const isoDay = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  if (!Number.isFinite(isoDay) || new Date(isoDay).toISOString().slice(0, 10) !== date) {
    throw new ReplayRequestError("invalid_date", "Use a valid date in YYYY-MM-DD format.", "date");
  }
  if (state.length !== 2 || !/^[A-Z]{2}$/.test(state)) {
    throw new ReplayRequestError("invalid_state", "Use a two-letter uppercase Brazilian state code.", "state");
  }
  function integer(field, maximum) {
    const value = String(cases[field]);
    if (value.trim() !== value || !/^(0|[1-9]\d{0,2})$/.test(value) || Number(value) > maximum) {
      throw new ReplayRequestError("invalid_range", `Use a whole number from 0 to ${maximum}.`, field);
    }
    return Number(value);
  }
  return {
    date, state, delay: integer("delay", 24), duplicates: integer("duplicates", 100),
    step: integer("step", MAX_STEP),
  };
}

function replay(searchParams) {
  const settings = readSettings(searchParams);
  const {date, state, delay, duplicates, step} = settings;
  const {daily, sourceFingerprint} = loadFixture();
  if (!Object.hasOwn(daily, date)) {
    throw new ReplayRequestError("date_unavailable", "No historical delivery cohorts exist for this date.", "date", 404);
  }
  const row = daily[date].find(entry => entry[0] === state);
  if (!row) {
    throw new ReplayRequestError("cohort_unavailable", "No historical delivery cohort exists for this date and state.", "state", 404);
  }

  const [, due, publishedOverdue, , postHandoff, baseline] = row;
  if (![due, publishedOverdue, postHandoff].every(Number.isSafeInteger) ||
      due < 1 || publishedOverdue > due || postHandoff < 0 || postHandoff > publishedOverdue) {
    throw new Error("Invalid historical delivery cohort.");
  }
  // Keep the final count anchored to the published aggregate without reconstructing any individual order.
  const simulatedConfirmations = Math.min(Math.ceil(postHandoff / 8), due - publishedOverdue);
  const day = Date.parse(date);
  const cutoff = day + 23 * HOUR;
  const batchCount = Math.min(3, simulatedConfirmations);
  const arrivals = [{kind: "issue", eventAt: cutoff, receivedAt: cutoff}];
  for (let i = 0, remaining = simulatedConfirmations; i < batchCount; i++) {
    const confirmationCount = Math.ceil(remaining / (batchCount - i));
    remaining -= confirmationCount;
    const eventAt = day + (20 + i) * HOUR;
    const receivedAt = eventAt + delay * HOUR;
    const delivery = {kind: "receipt", deliveryId: `receipt-${i + 1}`, confirmationCount, eventAt, receivedAt};
    arrivals.push(delivery);
    const desiredSoFar = Math.round((i + 1) * duplicates / 100);
    if (desiredSoFar > Math.round(i * duplicates / 100)) {
      arrivals.push({...delivery, receivedAt: receivedAt + 60000});
    }
  }
  // At the cutoff, receipts delivered exactly on time are included in the first edition.
  arrivals.sort((a, b) => a.receivedAt - b.receivedAt || Number(a.kind === "issue") - Number(b.kind === "issue"));

  const iso = timestamp => new Date(timestamp).toISOString();
  const editions = [];
  const timeline = [];
  const seen = new Set();
  let currentOverdue = null, issuedOverdue = null, revisionOverdue = null;
  let duplicateAttempts = 0, lateConfirmations = 0;
  function checkpoint(kind, fields = {}) {
    timeline.push({step: timeline.length, kind, currentOverdue, issuedOverdue, revisionOverdue,
      duplicateAttempts, lateConfirmations, ...fields});
  }
  function edition(kind, time) {
    const receivedAt = iso(time);
    const edition = editions.length + 1;
    editions.push({edition, kind, step: timeline.length, receivedAt, overdue: currentOverdue});
    checkpoint(kind, {eventAt: receivedAt, receivedAt, edition});
  }
  checkpoint("start");
  currentOverdue = publishedOverdue + simulatedConfirmations;
  checkpoint("cohort", {eventAt: iso(day + 18 * HOUR), receivedAt: iso(day + 18 * HOUR)});
  for (const delivery of arrivals) {
    if (delivery.kind === "issue") {
      issuedOverdue = currentOverdue;
      edition("issue", delivery.receivedAt);
      continue;
    }
    const {deliveryId, confirmationCount} = delivery;
    const fields = {deliveryId, confirmationCount, eventAt: iso(delivery.eventAt), receivedAt: iso(delivery.receivedAt)};
    if (seen.has(deliveryId)) {
      duplicateAttempts++;
      checkpoint("duplicate", fields);
      continue;
    }
    seen.add(deliveryId);
    currentOverdue -= confirmationCount;
    if (issuedOverdue !== null) lateConfirmations += confirmationCount;
    checkpoint("receipt", fields);
    if (issuedOverdue !== null) {
      revisionOverdue = currentOverdue;
      edition("revision", delivery.receivedAt);
    }
  }

  const maxStep = timeline.length - 1;
  if (step > maxStep) {
    throw new ReplayRequestError("step_unavailable", `This replay has checkpoints from 0 to ${maxStep}.`, "step");
  }
  return {
    version: `replay-v${VERSION}-${sourceFingerprint.slice(0, 12)}`, sourceFingerprint, settings, maxStep,
    simulation: "Published historical aggregate; synthetic receipt batches, timings, duplicates and editions. Not a live feed.",
    cohort: {due, baseline, publishedOverdue, simulatedConfirmations},
    timeline, editions,
    comparison: {baselineIssued: publishedOverdue, scenarioIssued: issuedOverdue, finalOverdue: currentOverdue},
  };
}

module.exports = {replay, ReplayRequestError};
