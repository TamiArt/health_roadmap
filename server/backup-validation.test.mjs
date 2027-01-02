import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateBackupPayload } from "./backup-validation.mjs";

const valid = {
  format: "life-maps-backup",
  schemaVersion: 1,
  exportedAt: "2026-11-25T00:00:00.000Z",
  records: {
    lifeEvents: [{ id: "event-1", title: "Event" }],
    children: [{ id: "child-1", name: "Child" }],
    "childHealth:child-1:labUploads": {
      cbc: [{ id: "upload-1", blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "dGVzdA==" } }],
    },
  },
};

describe("server backup validation", () => {
  it("accepts a valid full backup with child records and encoded attachments", () => {
    assert.equal(validateBackupPayload(valid), true);
  });

  it("validates versioned deletion tombstones without medical payload data", () => {
    const records = {
      ...valid.records,
      syncTombstones: { lifeEvents: {
        "event-1": { version: 2, deletedAt: "2026-11-25T12:00:00.000Z" },
      } },
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    records.syncTombstones.lifeEvents["event-1"].version = 0;
    assert.equal(validateBackupPayload({ ...valid, records }), false);
  });

  it("validates adult and child medical calendar plans", () => {
    const event = {
      id: "plan-1", type: "treatment", title: "Treatment course", date: "2026-12-01",
      endDate: "2026-12-14", time: "09:00", status: "planned", facility: "Clinic",
      details: "Follow the clinician's instructions",
      reminder: { enabled: true, leadDays: 2, time: "08:30" },
      link: { type: "health", id: "event-1", label: "Health event" },
      createdAt: "2026-11-25T12:00:00.000Z", updatedAt: "2026-11-25T12:00:00.000Z",
    };
    const records = {
      ...valid.records,
      calendarEvents: [event],
      "childHealth:child-1:calendarEvents": [{ ...event, id: "child-plan-1", link: undefined }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    assert.equal(validateBackupPayload({ ...valid, records: { ...records, calendarEvents: [{ ...event, endDate: "2026-11-30" }] } }), false);
    assert.equal(validateBackupPayload({ ...valid, records: { ...records, calendarEvents: [{ ...event, reminder: { ...event.reminder, leadDays: 366 } }] } }), false);
  });

  it("rejects unknown keys and orphaned child records", () => {
    assert.equal(validateBackupPayload({ ...valid, records: { ...valid.records, credentials: {} } }), false);
    assert.equal(validateBackupPayload({ ...valid, records: { "childHealth:missing:healthEvents": [] } }), false);
  });

  it("accepts valid custom lab lists for adult and child profiles and rejects malformed entries", () => {
    const records = {
      ...valid.records,
      labCustomTests: [{ id: "custom-1", name: "Additional test", what: "Clinician requested", frequency: "As directed", gender: "all" }],
      gynecologyLabCustomTests: [{ id: "custom-gyn-1", name: "Gynecology test", what: "", frequency: "As directed", gender: "f" }],
      "childHealth:child-1:labCustomTests": [{ id: "custom-child-1", name: "Child test", what: "", frequency: "As directed", gender: "all" }],
      "childHealth:child-1:urologyLabCustomTests": [{ id: "custom-uro-child-1", name: "Urology test", what: "", frequency: "As directed", gender: "m" }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    assert.equal(validateBackupPayload({ ...valid, records: {
      ...records,
      labCustomTests: [{ id: "bad", name: "   ", what: "", frequency: "", gender: "all" }],
    } }), false);
    assert.equal(validateBackupPayload({ ...valid, records: {
      ...records,
      "childHealth:missing:labCustomTests": [],
    } }), false);
  });

  it("validates ultrasound reports and caps attachments at three", () => {
    const report = {
      id: "us-1", type: "Abdominal ultrasound", date: "2026-12-20",
      doctorSurname: "Ivanova", result: "No acute findings.",
      attachments: [
        { id: "us-file-1", name: "image.jpg", mimeType: "image/jpeg", blob: { __lifeMapsBlob: true, mimeType: "image/jpeg", base64: "dGVzdA==" } },
        { id: "us-file-2", name: "report.pdf", mimeType: "application/pdf", blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "dGVzdA==" } },
      ],
    };
    const records = {
      ...valid.records,
      ultrasoundRecords: [report],
      "childHealth:child-1:ultrasoundRecords": [{ ...report, id: "child-us-1", attachments: [] }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    assert.equal(validateBackupPayload({ ...valid, records: {
      ...records,
      ultrasoundRecords: [{ ...report, attachments: [...report.attachments, { ...report.attachments[0], id: "3" }, { ...report.attachments[0], id: "4" }] }],
    } }), false);
    assert.equal(validateBackupPayload({ ...valid, records: {
      ...records,
      ultrasoundRecords: [{ ...report, doctorSurname: "  " }],
    } }), false);
  });

  it("accepts dated vaccination history in adult and child profiles", () => {
    const records = {
      ...valid.records,
      vaccineRecords: [{ id: "dose-1", vaccineId: "mmr", vaccineName: "MMR", date: "2026-04-12", dose: "1", facility: "Clinic", notes: "" }],
      "childHealth:child-1:vaccineRecords": [{ id: "child-dose-1", vaccineId: "dtp", vaccineName: "DTP", date: "2026-04-13", dose: "2", facility: "", notes: "" }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
  });

  it("validates vaccination records and their attached certificates", () => {
    const records = {
      ...valid.records,
      vaccineRecords: [{
        id: "dose-1", vaccineId: "mmr", vaccineName: "MMR", date: "2026-04-12",
        dose: "1", facility: "", notes: "",
        documents: [{ id: "cert-1", name: "certificate.pdf", mimeType: "application/pdf",
          blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "dGVzdA==" } }],
      }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    records.vaccineRecords[0].date = "2026-02-30";
    assert.equal(validateBackupPayload({ ...valid, records }), false);
  });

  it("accepts multiple encoded documents on a single lab result", () => {
    const records = {
      ...valid.records,
      labResultEntries: [{
        id: "lab-1", testId: "cbc", testName: "CBC", date: "2026-11-20",
        indicators: [{ id: "hb", name: "Hemoglobin", value: 125, unit: "g/l" }],
        notes: "",
        documents: [
          { id: "doc-1", name: "first.pdf", mimeType: "application/pdf", blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "Zmlyc3Q=" } },
          { id: "doc-2", name: "second.pdf", mimeType: "application/pdf", blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "c2Vjb25k" } },
        ],
      }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    records.labResultEntries[0].documents[1].blob.base64 = "broken";
    assert.equal(validateBackupPayload({ ...valid, records }), false);
  });

  it("rejects malformed attachment encodings before storing the backup", () => {
    const malformed = structuredClone(valid);
    malformed.records["childHealth:child-1:labUploads"].cbc[0].blob.base64 = "not-base64";
    assert.equal(validateBackupPayload(malformed), false);
  });

  it("rejects invalid medical dates and duplicate record identifiers", () => {
    const badEvent = { ...valid, records: { healthEvents: [{ id: "event-1", date: "2026-02-30", title: "Осмотр" }] } };
    assert.equal(validateBackupPayload(badEvent), false);
    const duplicateChildren = { ...valid, records: { children: [{ id: "child-1" }, { id: "child-1" }] } };
    assert.equal(validateBackupPayload(duplicateChildren), false);
    const duplicateIndicators = { ...valid, records: { labResultEntries: [{
      id: "lab-1", testName: "ОАК", date: "2026-11-20",
      indicators: [{ id: "hb", name: "Hb", value: 120, unit: "г/л" }, { id: "hb", name: "Hb2", value: 121, unit: "г/л" }],
    }] } };
    assert.equal(validateBackupPayload(duplicateIndicators), false);
    const duplicateLabEntries = { ...valid, records: { labResultEntries: [
      { id: "same", testName: "ОАК", date: "2026-11-20", indicators: [{ id: "hb1", name: "Hb", value: 120, unit: "г/л" }] },
      { id: "same", testName: "ОАК", date: "2026-11-20", indicators: [{ id: "hb2", name: "Hb", value: 121, unit: "г/л" }] },
    ] } };
    assert.equal(validateBackupPayload(duplicateLabEntries), false);
  });

  it("rejects malformed medical measurements and excessive nesting", () => {
    const malformedDate = { ...valid, records: { ...valid.records, labMeasurements: { ferritin: [
      { id: "m1", date: "2026-02-30", value: "10", unit: "ng/ml" },
    ] } } };
    assert.equal(validateBackupPayload(malformedDate), false);
    let nested = {};
    let cursor = nested;
    for (let index = 0; index < 82; index += 1) cursor = cursor.next = {};
    assert.equal(validateBackupPayload({ ...valid, records: { notificationSettings: nested } }), false);
  });
  it("accepts adult and child health monitoring records and rejects malformed measurements", () => {
    const monitoring = [{
      id: "monitor-1",
      name: "Blood pressure",
      nextDueDate: "2026-12-01",
      lastCheckedDate: "2026-11-24",
      reminder: { enabled: true, leadDays: 3, time: "09:00" },
      measurements: [{ id: "reading-1", date: "2026-11-24", value: 120, unit: "mmHg" }],
    }];
    const records = {
      ...valid.records,
      healthMonitoring: monitoring,
      "childHealth:child-1:healthMonitoring": [{
        ...monitoring[0],
        id: "child-monitor-1",
        measurements: [{ id: "child-reading-1", date: "2026-11-23", value: 118, unit: "mmHg" }],
      }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);

    const malformed = structuredClone(records);
    malformed.healthMonitoring[0].measurements[0].date = "2026-02-30";
    assert.equal(validateBackupPayload({ ...valid, records: malformed }), false);
  });

  it("accepts the preventive checklist and specialized lab collections without silently dropping data", () => {
    const value = { ...valid, records: { ...valid.records, preventiveChecklist: { screening: true, checkup: false },
      gynecologyLabMeasurements: { smear: [{ id: "m1", date: "2026-10-01", value: "NILM", unit: "" }] },
      urologyLabUploads: { psa: [{ id: "u1", blob: { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "dGVzdA==" } }] } } };
    assert.equal(validateBackupPayload(value), true);
    assert.equal(validateBackupPayload({ ...value, records: { ...value.records, preventiveChecklist: { screening: "true" } } }), false);
    value.records.gynecologyLabMeasurements.smear[0].date = "2026-02-30";
    assert.equal(validateBackupPayload(value), false);
  });

  it("accepts large canonical base64 without a regexp stack overflow; rejects invalid padding bits", () => {
    const blob = { __lifeMapsBlob: true, mimeType: "application/pdf", base64: "AAAA".repeat(1_000_000) };
    const value = { ...valid, records: { labUploads: { test: [{ id: "large", blob }] } } };
    assert.equal(validateBackupPayload(value), true);
    blob.base64 = "AB==";
    assert.equal(validateBackupPayload(value), false);
  });

});

  it("validates dated illness history and hereditary conditions for adult and child profiles", () => {
    const illness = { id: "illness-1", date: "2026-12-20", title: "Pneumonia", details: "Recovered at home", doctorConclusion: "Follow-up completed", author: "user" };
    const hereditary = { id: "family-1", relation: "Mother", condition: "Type 2 diabetes", procedures: "Gallbladder surgery", notes: "Age at diagnosis unknown" };
    const records = {
      ...valid.records,
      illnessHistory: [illness],
      hereditaryConditions: [hereditary],
      "childHealth:child-1:illnessHistory": [{ ...illness, id: "child-illness-1", author: "ai" }],
      "childHealth:child-1:hereditaryConditions": [{ ...hereditary, id: "child-family-1" }],
    };
    assert.equal(validateBackupPayload({ ...valid, records }), true);
    assert.equal(validateBackupPayload({ ...valid, records: { ...records, illnessHistory: [{ ...illness, date: "2026-02-30" }] } }), false);
    assert.equal(validateBackupPayload({ ...valid, records: { ...records, hereditaryConditions: [{ ...hereditary, relation: "" }] } }), false);
  });
