'use strict';

const { DatabaseSync } = require('node:sqlite');

// An app profile belongs to a single OS user. No TCP listener or shared account.
const migration = `
  CREATE TABLE profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    balance INTEGER NOT NULL CHECK (balance BETWEEN 0 AND 9007199254740991),
    settings TEXT NOT NULL CHECK (json_valid(settings) AND json_type(settings) = 'object'),
    updated_at INTEGER NOT NULL CHECK (updated_at > 0)
  ) STRICT;
  CREATE TABLE transfers (
    id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128),
    profile_id INTEGER NOT NULL DEFAULT 1 REFERENCES profile(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    status TEXT NOT NULL CHECK (status IN
      ('queued','scheduled','downloading','paused','retrying','completed','canceled','error')),
    record TEXT NOT NULL CHECK (json_valid(record) AND
      json_extract(record,'$.id') IS id AND json_extract(record,'$.status') IS status),
    updated_at INTEGER NOT NULL CHECK (updated_at > 0)
  ) STRICT;
  CREATE INDEX transfers_order ON transfers(profile_id,ordinal DESC);
  CREATE INDEX transfers_by_status ON transfers(profile_id,status,ordinal DESC);
  PRAGMA user_version=1;
`;

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function openDatabase(filename) {
  const db = new DatabaseSync(filename, {
    enableForeignKeyConstraints: true, enableDoubleQuotedStringLiterals: false, allowExtension: false
  });
  try {
    db.exec('PRAGMA busy_timeout=1200; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;');
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version > 1) throw new Error('This profile needs a newer version of Campfire.');
    if (db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') {
      throw Object.assign(new Error('Damaged profile database.'), {errcode:11});
    }
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=256;');
    if (version === 0) transaction(db, () => db.exec(migration));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
module.exports = { openDatabase, transaction };
