'use client';

import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import { fetchWithErpCache, getCacheSyncMeta } from '../lib/client/erp_memory_cache';
import { memo, useEffect, useMemo, useState } from 'react';
import {
  BookOpen, ChevronDown, Eye, EyeOff, GraduationCap, RefreshCw, ShieldCheck,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';

type Course = {
  code: string;
  name: string;
  grade: string;
  gradePoint: number;
  credits: number;
  promotion: string;
  academicYear: string;
  semester: string;
};
type Report = {
  source: 'erp';
  cgpa: number;
  registeredCredits: number;
  declaredCredits: number;
  obtainedCredits: number;
  awaitingCredits: number;
  cumulative: number;
  courses: Course[];
};

function validReport(value: unknown): value is Report {
  if (!value || typeof value !== 'object') return false;
  const report = value as Partial<Report>;
  return (
    report.source === 'erp' &&
    typeof report.cgpa === 'number' &&
    report.cgpa >= 0 &&
    report.cgpa <= 10 &&
    ['registeredCredits', 'declaredCredits', 'obtainedCredits', 'awaitingCredits', 'cumulative'].every(
      (key) => typeof (report as unknown as Record<string, unknown>)[key] === 'number',
    ) &&
    Array.isArray(report.courses) &&
    report.courses.length <= 400
  );
}

function num(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export default memo(function CGPAScreen() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refetch, setRefetch] = useState(0);
  const [masked, setMasked] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const syncMeta = report ? getCacheSyncMeta('erp:cgpa', CACHE_FRESHNESS_MS.cgpa) : null;

  useEffect(() => {
    const controller = new AbortController();
    async function sync() {
      setLoading(true);
      setError('');
      try {
        const payload = await fetchWithErpCache<unknown>(
          'erp:cgpa',
          (innerSignal) =>
            dashboardJsonFetch<unknown>(
              '/api/erp/cgpa',
              { signal: innerSignal },
              'CGPA could not be retrieved from ERP. Please retry.',
            ),
          {
            forceRefresh: refetch > 0,
            staleTimeMs: CACHE_FRESHNESS_MS.cgpa,
            maxAgeMs: CACHE_RETENTION_MS.cgpa,
            signal: controller.signal,
          },
        );
        if (!validReport(payload)) throw new Error('ERP returned an unexpected CGPA format.');
        if (!controller.signal.aborted) {
          setReport(payload);
          if (typeof window !== 'undefined') {
            const fp = `${payload.cgpa}:${payload.courses.length}:${payload.obtainedCredits}`;
            window.dispatchEvent(
              new CustomEvent('attendly:sync-snapshot', {
                detail: { domain: 'cgpa', summary: { fingerprint: fp } },
              }),
            );
          }
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Unable to fetch CGPA.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void sync();
    return () => controller.abort();
  }, [refetch]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; year: string; semester: string; courses: Course[] }>();
    for (const c of report?.courses || []) {
      const key = c.academicYear + '|' + c.semester;
      const group = map.get(key) || { key, year: c.academicYear, semester: c.semester, courses: [] };
      group.courses.push(c);
      map.set(key, group);
    }
    return [...map.values()];
  }, [report]);

  const isExpanded = (key: string, index: number) =>
    expandedGroups[key] !== undefined ? expandedGroups[key] : index === 0;

  return (
    <div className="at-cgpa">
      <div className="at-cgpa-toolbar">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> OFFICIAL ERP RESULTS
          </div>
          <h1>My CGPA &amp; Grades</h1>
          <p>Your cumulative GPA, credits and semester-wise grades straight from ERP.</p>
        </div>
        <div className="at-cgpa-toolbar-actions">
          {syncMeta && (
            <span className={'at-sync-chip ' + (syncMeta.isStale ? 'is-stale' : '')} title="Last synchronized">
              {syncMeta.label}{syncMeta.isStale ? ' · Stale' : ''}
            </span>
          )}
          <button
            type="button"
            className="at-btn at-btn-outline"
            aria-pressed={masked}
            onClick={() => setMasked((v) => !v)}>
            {masked ? (
              <>
                <Eye size={16} /> Reveal values
              </>
            ) : (
              <>
                <EyeOff size={16} /> Hide values
              </>
            )}
          </button>
          <button
            className="at-btn at-btn-primary"
            type="button"
            disabled={loading}
            onClick={() => setRefetch((v) => v + 1)}>
            <RefreshCw size={16} className={loading ? 'at-spin-icon' : ''} />
            {loading ? 'Loading…' : 'Refresh CGPA'}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="at-message at-message-error">
          {error}
        </div>
      )}

      {loading && !report && <LoadingSkeleton variant="cards" rows={3} label="Loading CGPA" />}

      {report && (
        <>
          <div className="at-cgpa-summary">
            <section className="at-cgpa-hero">
              <div className="at-cgpa-hero-accent" />
              <div className="at-cgpa-eyebrow">
                <GraduationCap size={16} /> CUMULATIVE GRADE POINT AVERAGE
              </div>
              <strong>{masked ? '••••' : report.cgpa.toFixed(2)}</strong>
              <span>Out of 10.00 · Official ERP record</span>
            </section>

            <section className="at-panel">
              <div className="at-panel-head">
                <div>
                  <h2>Credits &amp; Progress</h2>
                  <p>Official credit totals across registered courses</p>
                </div>
              </div>
              <div className="at-cgpa-credit-grid">
                <div className="at-cgpa-credit-box">
                  <span>Registered credits</span>
                  <strong>{masked ? '••' : num(report.registeredCredits)}</strong>
                </div>
                <div className="at-cgpa-credit-box">
                  <span>Obtained credits</span>
                  <strong>{masked ? '••' : num(report.obtainedCredits)}</strong>
                </div>
                <div className="at-cgpa-credit-box">
                  <span>Declared credits</span>
                  <strong>{masked ? '••' : num(report.declaredCredits)}</strong>
                </div>
                <div className="at-cgpa-credit-box">
                  <span>Pending credits</span>
                  <strong>{masked ? '••' : num(report.awaitingCredits)}</strong>
                </div>
              </div>
              <p className="at-cgpa-cum-note">
                ERP cumulative value: <strong>{masked ? '••' : num(report.cumulative)}</strong>
              </p>
            </section>
          </div>

          <div className="at-cgpa-head">
            <h2>
              Semester Course Results <span>{report.courses.length}</span>
            </h2>
            <p>Tap any semester card to expand or collapse course grades.</p>
          </div>

          {groups.length === 0 ? (
            <EmptyState
              icon={<GraduationCap size={24} />}
              title="No course grades returned"
              description="No completed course grade entries were found in your ERP record."
            />
          ) : (
            groups.map((group, groupIndex) => {
              const open = isExpanded(group.key, groupIndex);
              return (
                <section className="at-panel at-cgpa-group" key={group.key}>
                  <button
                    type="button"
                    className="at-cgpa-group-trigger"
                    aria-expanded={open}
                    onClick={() =>
                      setExpandedGroups((prev) => ({ ...prev, [group.key]: !open }))
                    }>
                    <BookOpen size={17} />
                    <strong>
                      {group.year} · {group.semester}
                    </strong>
                    <span>{group.courses.length} courses</span>
                    <ChevronDown
                      size={17}
                      className={'at-subj-chevron ' + (open ? 'is-open' : '')}
                    />
                  </button>

                  {open && (
                    <>
                      <div className="at-cgpa-table-wrap">
                        <table className="at-cgpa-table">
                          <thead>
                            <tr>
                              <th>Course</th>
                              <th>Grade</th>
                              <th>Grade point</th>
                              <th>Credits</th>
                              <th>Promotion</th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.courses.map((course, index) => (
                              <tr key={course.code + '-' + index}>
                                <td>
                                  <strong>{course.name}</strong>
                                  <small>{course.code}</small>
                                </td>
                                <td>
                                  <span className="at-grade-badge">
                                    {masked ? '•' : course.grade}
                                  </span>
                                </td>
                                <td>{masked ? '•' : num(course.gradePoint)}</td>
                                <td>{num(course.credits)}</td>
                                <td>{course.promotion || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="at-cgpa-mobile-cards">
                        {group.courses.map((course, index) => (
                          <div className="at-cgpa-mobile-card" key={course.code + '-m-' + index}>
                            <div className="at-cgpa-mobile-card-top">
                              <div>
                                <strong>{course.name}</strong>
                                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                                  {course.code}
                                </div>
                              </div>
                              <span className="at-grade-badge">
                                {masked ? '•' : course.grade}
                              </span>
                            </div>
                            <div className="at-cgpa-mobile-card-meta">
                              <span>Point: {masked ? '•' : num(course.gradePoint)}</span>
                              <span>Credits: {num(course.credits)}</span>
                              <span>Promotion: {course.promotion || '—'}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              );
            })
          )}

          <div className="at-cgpa-foot">
            <ShieldCheck size={16} />
            <p>
              Grades and CGPA are displayed directly from your authenticated university ERP
              session and are never stored on this device.
            </p>
          </div>
        </>
      )}
    </div>
  );
});
