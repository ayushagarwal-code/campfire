'use strict';

const { openDatabase, transaction } = require('../db/schema.cjs');

// Only the single-instance desktop process may write this profile. A revision
// check also rejects a stale writer after a second process opens the same DB.
function openRepository(filename) {
  const db = openDatabase(filename);
  let revision = 0;
  let loaded = false;
  let previous = new Map();
  const row = db.prepare('SELECT revision,balance,settings FROM profile WHERE id=1');
  const page = db.prepare('SELECT id,ordinal,record FROM transfers WHERE profile_id=1 ORDER BY ordinal DESC LIMIT ? OFFSET ?');
  const insert = db.prepare('INSERT INTO profile(id,revision,balance,settings,updated_at) VALUES(1,1,?,?,?)');
  const edit = db.prepare('UPDATE profile SET revision=revision+1,balance=?,settings=?,updated_at=? WHERE id=1 AND revision=?');
  const put = db.prepare(`INSERT INTO transfers(id,ordinal,status,record,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET ordinal=excluded.ordinal,status=excluded.status,
    record=excluded.record,updated_at=excluded.updated_at`);
  const remove = db.prepare('DELETE FROM transfers WHERE id=?');

  function list(offset = 0, limit = 100) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError('Invalid download page.');
    }
    return page.all(limit, offset);
  }

  function load() {
    const current = row.get();
    const records = new Map();
    const items = [];
    if (current) {
      for (;;) {
        const batch = list(items.length);
        for (const entry of batch) {
          records.set(entry.id, entry);
          items.push(JSON.parse(entry.record));
        }
        if (batch.length < 100) break;
      }
    }
    previous = records;
    revision = current?.revision ?? 0;
    loaded = true;
    return current && { ...JSON.parse(current.settings), marshmallows: current.balance, items };
  }

  function commit({items, marshmallows, ...preferences}) {
    if (!loaded) throw new Error('Load the profile before saving.');
    const next = new Map();
    const settings = JSON.stringify(preferences);
    const now = Date.now();
    // Number from oldest to newest so adding a file does not rewrite old rows.
    for (let ordinal = 0; ordinal < items.length; ordinal++) {
      const item = items[items.length - 1 - ordinal];
      if (next.has(item.id)) throw new Error('Duplicate transfer identifier.');
      next.set(item.id, {ordinal, record:JSON.stringify(item), status:item.status});
    }
    transaction(db, () => {
      if (!revision) insert.run(marshmallows, settings, now);
      else if (!edit.run(marshmallows, settings, now, revision).changes) {
        throw new Error('Another process has changed this profile. Reopen Campfire.');
      }
      for (const [id, entry] of next) {
        const old = previous.get(id);
        if (old?.ordinal !== entry.ordinal || old.record !== entry.record) {
          put.run(id, entry.ordinal, entry.status, entry.record, now);
        }
      }
      for (const id of previous.keys()) if (!next.has(id)) remove.run(id);
    });
    previous = next;
    revision++;
  }

  return { load, list, commit, close: () => db.close() };
}

module.exports = { openRepository };
