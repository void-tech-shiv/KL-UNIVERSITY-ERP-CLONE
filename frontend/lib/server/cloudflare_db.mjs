export class InMemoryD1Database {
  constructor(seedDefaultFlags = true) {
    this.tables = new Map([
      ['users', []],
      ['student_settings', []],
      ['advertisements', []],
      ['notifications', []],
      ['notification_reads', []],
      ['devices', []],
      ['feature_flags', []],
      ['daily_analytics', []],
      ['admin_audit_logs', []],
    ]);

    if (seedDefaultFlags) {
      const now = Date.now();
      const flags = [
        ['hostel_outpass', 0, '{"reason":"Temporarily disabled"}'],
        ['internal_marks_beta', 1, '{"badge":"BETA"}'],
        ['advertisements', 0, '{"maxPerPlacement":1}'],
        ['admin_announcements', 1, '{}'],
        ['cloud_settings_sync', 1, '{"debounceMs":700}'],
        [
          'maintenance_mode',
          0,
          '{"message":"Scheduled maintenance is in progress. Academic ERP features remain available."}',
        ],
      ];
      const list = this.tables.get('feature_flags');
      for (const [k, en, cfg] of flags) {
        list.push({ feature_key: k, enabled: en, configuration: cfg, updated_at: now });
      }
    }
  }

  prepare(query) {
    const db = this;
    let params = [];
    const stmt = {
      bind(...values) {
        params = values;
        return stmt;
      },
      async first(colName) {
        const res = await stmt.all();
        if (!res.results.length) return null;
        const row = res.results[0];
        if (colName) return row[colName] ?? null;
        return row;
      },
      async all() {
        return { results: db.executeSelect(query, params), success: true };
      },
      async run() {
        const changes = db.executeWrite(query, params);
        return { success: true, meta: { changes } };
      },
    };
    return stmt;
  }

  async batch(statements) {
    const out = [];
    for (const s of statements) {
      out.push(await s.run());
    }
    return out;
  }

  getTable(name) {
    const t = this.tables.get(name);
    if (!t) throw new Error(`Unknown table: ${name}`);
    return t;
  }

  executeSelect(rawSql, params) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (/^SELECT feature_key, enabled, configuration, updated_at FROM feature_flags/i.test(sql)) {
      if (/WHERE feature_key = \?/i.test(sql)) {
        return this.getTable('feature_flags')
          .filter((r) => r.feature_key === params[0])
          .map((r) => ({ ...r }));
      }
      return this.getTable('feature_flags').map((r) => ({ ...r }));
    }

    if (/^SELECT id, opaque_account_identifier, created_at, last_active_at, account_status FROM users/i.test(sql)) {
      if (/WHERE opaque_account_identifier = \?/i.test(sql)) {
        return this.getTable('users')
          .filter((r) => r.opaque_account_identifier === params[0])
          .map((r) => ({ ...r }));
      }
      if (/WHERE id = \?/i.test(sql)) {
        return this.getTable('users')
          .filter((r) => r.id === params[0])
          .map((r) => ({ ...r }));
      }
      return [...this.getTable('users')]
        .sort((a, b) => Number(b.last_active_at) - Number(a.last_active_at))
        .slice(0, Number(params[0] ?? 50))
        .map((r) => ({ ...r }));
    }

    if (/^SELECT COUNT\(\*\) AS cnt FROM users/i.test(sql)) {
      if (/WHERE account_status = \?/i.test(sql)) {
        return [{ cnt: this.getTable('users').filter((r) => r.account_status === params[0]).length }];
      }
      return [{ cnt: this.getTable('users').length }];
    }

    if (/^SELECT \* FROM student_settings WHERE user_id = \?/i.test(sql)) {
      return this.getTable('student_settings')
        .filter((r) => r.user_id === params[0])
        .map((r) => ({ ...r }));
    }

    if (/^SELECT COUNT\(\*\) AS cnt FROM student_settings/i.test(sql)) {
      return [{ cnt: this.getTable('student_settings').length }];
    }

    if (/^SELECT \* FROM advertisements/i.test(sql)) {
      let rows = [...this.getTable('advertisements')];
      if (/WHERE id = \?/i.test(sql)) {
        rows = rows.filter((r) => r.id === params[0]);
      } else if (/WHERE status = 'active' AND start_at <= \? AND end_at > \?/i.test(sql)) {
        const now = Number(params[0]);
        rows = rows.filter(
          (r) => r.status === 'active' && Number(r.start_at) <= now && Number(r.end_at) > now,
        );
      }
      rows.sort(
        (a, b) =>
          Number(b.priority) - Number(a.priority) || Number(b.updated_at) - Number(a.updated_at),
      );
      if (/LIMIT \? OFFSET \?/i.test(sql)) {
        const limit = Number(params[params.length - 2] ?? 25);
        const offset = Number(params[params.length - 1] ?? 0);
        rows = rows.slice(offset, offset + limit);
      }
      return rows.map((r) => ({ ...r }));
    }

    if (/^SELECT COUNT\(\*\) AS cnt FROM advertisements/i.test(sql)) {
      if (/WHERE status = 'active'/i.test(sql)) {
        return [{ cnt: this.getTable('advertisements').filter((r) => r.status === 'active').length }];
      }
      return [{ cnt: this.getTable('advertisements').length }];
    }

    if (/^SELECT \* FROM notifications/i.test(sql)) {
      let rows = [...this.getTable('notifications')];
      if (/WHERE id = \?/i.test(sql)) {
        rows = rows.filter((r) => r.id === params[0]);
      } else if (/WHERE status IN \('published', 'scheduled'\) AND scheduled_at <= \? AND expires_at > \?/i.test(sql)) {
        const now = Number(params[0]);
        rows = rows.filter(
          (r) =>
            (r.status === 'published' || r.status === 'scheduled') &&
            Number(r.scheduled_at) <= now &&
            Number(r.expires_at) > now,
        );
      }
      rows.sort((a, b) => Number(b.scheduled_at) - Number(a.scheduled_at));
      if (/LIMIT \? OFFSET \?/i.test(sql)) {
        const limit = Number(params[params.length - 2] ?? 25);
        const offset = Number(params[params.length - 1] ?? 0);
        rows = rows.slice(offset, offset + limit);
      }
      return rows.map((r) => ({ ...r }));
    }

    if (/^SELECT notification_id, read_at FROM notification_reads WHERE user_id = \?/i.test(sql)) {
      return this.getTable('notification_reads')
        .filter((r) => r.user_id === params[0])
        .map((r) => ({ ...r }));
    }

    if (/^SELECT \* FROM devices WHERE user_id = \?/i.test(sql)) {
      return this.getTable('devices')
        .filter((r) => r.user_id === params[0])
        .map((r) => ({ ...r }));
    }

    if (/^SELECT push_token, platform FROM devices WHERE push_consent = 1 AND push_token <> ''/i.test(sql)) {
      const plat = params[0];
      return this.getTable('devices')
        .filter(
          (r) =>
            Number(r.push_consent) === 1 &&
            String(r.push_token || '') !== '' &&
            (!plat || plat === 'all' || r.platform === plat),
        )
        .map((r) => ({ push_token: r.push_token, platform: r.platform }));
    }

    if (/^SELECT COUNT\(\*\) AS cnt FROM devices/i.test(sql)) {
      if (/WHERE push_consent = 1 AND push_token <> ''/i.test(sql)) {
        return [
          {
            cnt: this.getTable('devices').filter(
              (r) => Number(r.push_consent) === 1 && String(r.push_token || '') !== '',
            ).length,
          },
        ];
      }
      return [{ cnt: this.getTable('devices').length }];
    }

    if (/^SELECT date, platform, active_user_estimate, advertisement_impressions, advertisement_clicks FROM daily_analytics/i.test(sql)) {
      return [...this.getTable('daily_analytics')]
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .slice(0, Number(params[0] ?? 30))
        .map((r) => ({ ...r }));
    }

    if (/^SELECT id, admin_id, action, resource_type, resource_id, created_at FROM admin_audit_logs/i.test(sql)) {
      const rows = [...this.getTable('admin_audit_logs')].sort(
        (a, b) => Number(b.created_at) - Number(a.created_at),
      );
      const limit = Number(params[0] ?? 50);
      const offset = Number(params[1] ?? 0);
      return rows.slice(offset, offset + limit).map((r) => ({ ...r }));
    }

    if (/^SELECT COUNT\(\*\) AS cnt FROM admin_audit_logs/i.test(sql)) {
      return [{ cnt: this.getTable('admin_audit_logs').length }];
    }

    throw new Error(`Unsupported test D1 SELECT SQL: ${sql}`);
  }

  executeWrite(rawSql, params) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (/^INSERT INTO users/i.test(sql)) {
      const users = this.getTable('users');
      const [id, opaque, createdAt, lastActiveAt, status] = params;
      const existing = users.find((r) => r.opaque_account_identifier === opaque);
      if (existing) {
        existing.last_active_at = lastActiveAt;
        return 1;
      }
      users.push({
        id,
        opaque_account_identifier: opaque,
        created_at: createdAt,
        last_active_at: lastActiveAt,
        account_status: status || 'active',
      });
      return 1;
    }

    if (/^UPDATE users SET account_status = \? WHERE id = \?/i.test(sql)) {
      const row = this.getTable('users').find((r) => r.id === params[1]);
      if (!row) return 0;
      row.account_status = params[0];
      return 1;
    }

    if (/^INSERT INTO student_settings/i.test(sql)) {
      const list = this.getTable('student_settings');
      const [
        user_id,
        nickname,
        theme,
        attendance_target,
        academic_session_mode,
        selected_academic_year,
        selected_semester,
        programme_preference,
        show_cgpa,
        notification_preferences,
        settings_version,
        updated_at,
      ] = params;
      const idx = list.findIndex((r) => r.user_id === user_id);
      const next = {
        user_id,
        nickname,
        theme,
        attendance_target,
        academic_session_mode,
        selected_academic_year,
        selected_semester,
        programme_preference,
        show_cgpa,
        notification_preferences,
        settings_version,
        updated_at,
      };
      if (idx >= 0) list[idx] = next;
      else list.push(next);
      return 1;
    }

    if (/^DELETE FROM student_settings WHERE user_id = \?/i.test(sql)) {
      const list = this.getTable('student_settings');
      const before = list.length;
      const kept = list.filter((r) => r.user_id !== params[0]);
      this.tables.set('student_settings', kept);
      return before - kept.length;
    }

    if (/^INSERT INTO advertisements/i.test(sql)) {
      const list = this.getTable('advertisements');
      const [
        id,
        title,
        description,
        image_url,
        destination_url,
        placement,
        platform,
        priority,
        start_at,
        end_at,
        status,
        created_at,
        updated_at,
      ] = params;
      list.push({
        id,
        title,
        description,
        image_url,
        destination_url,
        placement,
        platform,
        priority,
        start_at,
        end_at,
        status,
        created_at,
        updated_at,
      });
      return 1;
    }

    if (/^UPDATE advertisements SET/i.test(sql)) {
      const list = this.getTable('advertisements');
      const id = params[params.length - 1];
      const row = list.find((r) => r.id === id);
      if (!row) return 0;
      const [
        title,
        description,
        image_url,
        destination_url,
        placement,
        platform,
        priority,
        start_at,
        end_at,
        status,
        updated_at,
      ] = params;
      Object.assign(row, {
        title,
        description,
        image_url,
        destination_url,
        placement,
        platform,
        priority,
        start_at,
        end_at,
        status,
        updated_at,
      });
      return 1;
    }

    if (/^INSERT INTO notifications/i.test(sql)) {
      const list = this.getTable('notifications');
      const [
        id,
        title,
        message,
        category,
        priority,
        target_platform,
        scheduled_at,
        expires_at,
        status,
        created_at,
      ] = params;
      list.push({
        id,
        title,
        message,
        category,
        priority,
        target_platform,
        scheduled_at,
        expires_at,
        status,
        created_at,
      });
      return 1;
    }

    if (/^UPDATE notifications SET/i.test(sql)) {
      const list = this.getTable('notifications');
      const id = params[params.length - 1];
      const row = list.find((r) => r.id === id);
      if (!row) return 0;
      const [title, message, category, priority, target_platform, scheduled_at, expires_at, status] =
        params;
      Object.assign(row, {
        title,
        message,
        category,
        priority,
        target_platform,
        scheduled_at,
        expires_at,
        status,
      });
      return 1;
    }

    if (/^DELETE FROM notifications WHERE expires_at < \?/i.test(sql)) {
      const list = this.getTable('notifications');
      const cutoff = Number(params[0]);
      const kept = list.filter((r) => Number(r.expires_at) >= cutoff);
      this.tables.set('notifications', kept);
      return list.length - kept.length;
    }

    if (/^INSERT OR IGNORE INTO notification_reads/i.test(sql)) {
      const list = this.getTable('notification_reads');
      const [user_id, notification_id, read_at] = params;
      if (!list.some((r) => r.user_id === user_id && r.notification_id === notification_id)) {
        list.push({ user_id, notification_id, read_at });
        return 1;
      }
      return 0;
    }

    if (/^DELETE FROM devices WHERE platform = \? AND push_token = \? AND user_id <> \?/i.test(sql)) {
      const list = this.getTable('devices');
      const [plat, tok, uid] = params;
      const kept = list.filter(
        (r) => !(r.platform === plat && r.push_token === tok && r.user_id !== uid),
      );
      this.tables.set('devices', kept);
      return list.length - kept.length;
    }

    if (/^INSERT INTO devices/i.test(sql)) {
      const list = this.getTable('devices');
      const [id, user_id, platform, app_version, push_token, push_consent, last_active_at] = params;
      const idx = list.findIndex((r) => r.id === id);
      const next = { id, user_id, platform, app_version, push_token, push_consent, last_active_at };
      if (idx >= 0) list[idx] = next;
      else list.push(next);
      return 1;
    }

    if (/^DELETE FROM devices WHERE id = \? AND user_id = \?/i.test(sql)) {
      const list = this.getTable('devices');
      const kept = list.filter((r) => !(r.id === params[0] && r.user_id === params[1]));
      this.tables.set('devices', kept);
      return list.length - kept.length;
    }

    if (/^INSERT INTO feature_flags/i.test(sql)) {
      const list = this.getTable('feature_flags');
      const [feature_key, enabled, configuration, updated_at] = params;
      const idx = list.findIndex((r) => r.feature_key === feature_key);
      const next = { feature_key, enabled, configuration, updated_at };
      if (idx >= 0) list[idx] = next;
      else list.push(next);
      return 1;
    }

    if (/^INSERT INTO daily_analytics/i.test(sql)) {
      const list = this.getTable('daily_analytics');
      const [date, platform, activeAdd, impAdd, clickAdd] = params;
      const row = list.find((r) => r.date === date && r.platform === platform);
      if (row) {
        row.active_user_estimate = Number(row.active_user_estimate) + Number(activeAdd);
        row.advertisement_impressions = Number(row.advertisement_impressions) + Number(impAdd);
        row.advertisement_clicks = Number(row.advertisement_clicks) + Number(clickAdd);
      } else {
        list.push({
          date,
          platform,
          active_user_estimate: Number(activeAdd),
          advertisement_impressions: Number(impAdd),
          advertisement_clicks: Number(clickAdd),
        });
      }
      return 1;
    }

    if (/^INSERT INTO admin_audit_logs/i.test(sql)) {
      const [id, admin_id, action, resource_type, resource_id, created_at] = params;
      this.getTable('admin_audit_logs').push({
        id,
        admin_id,
        action,
        resource_type,
        resource_id,
        created_at,
      });
      return 1;
    }

    throw new Error(`Unsupported test D1 WRITE SQL: ${sql}`);
  }
}

export class InMemoryR2Bucket {
  constructor() {
    this.objects = new Map();
  }

  async put(key, value, options) {
    const bytes =
      value instanceof Uint8Array
        ? value
        : typeof value === 'string'
          ? new TextEncoder().encode(value)
          : new Uint8Array(value);
    this.objects.set(key, {
      bytes,
      contentType: options?.httpMetadata?.contentType || 'application/octet-stream',
    });
  }

  async get(key) {
    const obj = this.objects.get(key);
    if (!obj) return null;
    return {
      body: obj.bytes,
      httpMetadata: { contentType: obj.contentType },
      size: obj.bytes.byteLength,
      async arrayBuffer() {
        return obj.bytes.buffer.slice(
          obj.bytes.byteOffset,
          obj.bytes.byteOffset + obj.bytes.byteLength,
        );
      },
    };
  }

  async delete(key) {
    this.objects.delete(key);
  }
}

let testOverrideBindings = null;

export function setCloudBindingsForTest(bindings) {
  testOverrideBindings = bindings;
}

export async function getCloudBindings() {
  if (testOverrideBindings) return testOverrideBindings;

  const g = globalThis;
  if (g.__attendlyCloudBindings) return g.__attendlyCloudBindings;
  if (g.__env__ && (g.__env__.DB || g.__env__.ADS_R2)) return g.__env__;

  const cfWorkersSpec = ['cloudflare', 'workers'].join(':');
  try {
    const mod = await import(/* webpackIgnore: true */ cfWorkersSpec);
    if (mod?.env) return mod.env;
  } catch {
    /* Running outside Cloudflare Workers */
  }

  return {
    APP_ENV: process.env.APP_ENV || process.env.NODE_ENV || 'development',
    ADMIN_ACCOUNTS_JSON: process.env.ADMIN_ACCOUNTS_JSON,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    ERP_SESSION_SECRET: process.env.ERP_SESSION_SECRET,
    FCM_SERVICE_ACCOUNT_JSON: process.env.FCM_SERVICE_ACCOUNT_JSON,
  };
}

export async function getCloudDb() {
  const bindings = await getCloudBindings();
  return bindings.DB ?? null;
}

export async function getAdsBucket() {
  const bindings = await getCloudBindings();
  return bindings.ADS_R2 ?? null;
}
