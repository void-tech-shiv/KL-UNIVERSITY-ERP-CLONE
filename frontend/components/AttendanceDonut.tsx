'use client';

import { memo, useState } from 'react';

export const AttendanceDonut = memo(function AttendanceDonut({
  attended,
  conducted,
  target = 75,
  size = 152,
}: {
  attended: number;
  conducted: number;
  target?: number;
  size?: number;
}) {
  const [hovered, setHovered] = useState<'attended' | 'missed' | null>(null);
  const missed = Math.max(0, conducted - attended);
  const percent = conducted > 0 ? (attended / conducted) * 100 : null;
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent));

  const strokeWidth = 15;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const attendedLen = (clamped / 100) * circumference;
  const missedLen = Math.max(0, circumference - attendedLen);

  const toneClass =
    percent === null
      ? 'neutral'
      : percent >= target
        ? 'success'
        : percent >= target - 10
          ? 'warning'
          : 'danger';

  const formatUnits = (value: number) =>
    Number.isInteger(value) ? String(value) : value.toFixed(2);

  return (
    <div className="at-donut-wrap">
      <div className="at-donut-ring" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={
            percent === null
              ? 'No attendance data loaded yet'
              : `Overall weighted attendance ${percent.toFixed(2)} percent`
          }>
          <circle
            className="at-donut-track"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={strokeWidth}
            fill="none"
          />
          {conducted > 0 && missedLen > 0.5 && (
            <circle
              className={
                'at-donut-missed ' + (hovered === 'missed' ? 'is-active' : '')
              }
              cx={size / 2}
              cy={size / 2}
              r={radius}
              strokeWidth={hovered === 'missed' ? strokeWidth + 3 : strokeWidth}
              strokeDasharray={`${missedLen} ${circumference}`}
              strokeDashoffset={-attendedLen}
              strokeLinecap="butt"
              fill="none"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              onMouseEnter={() => setHovered('missed')}
              onMouseLeave={() => setHovered(null)}
            />
          )}
          {conducted > 0 && attendedLen > 0 && (
            <circle
              className={
                'at-donut-fill at-donut-fill--' +
                toneClass +
                (hovered === 'attended' ? ' is-active' : '')
              }
              cx={size / 2}
              cy={size / 2}
              r={radius}
              strokeWidth={hovered === 'attended' ? strokeWidth + 3 : strokeWidth}
              strokeDasharray={`${attendedLen} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="round"
              fill="none"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              onMouseEnter={() => setHovered('attended')}
              onMouseLeave={() => setHovered(null)}
            />
          )}
        </svg>
        <div className="at-donut-center">
          <strong>
            {hovered === 'attended' && conducted > 0
              ? formatUnits(attended)
              : hovered === 'missed' && conducted > 0
                ? formatUnits(missed)
                : percent === null
                  ? '—'
                  : percent.toFixed(1) + '%'}
          </strong>
          <span>
            {hovered === 'attended'
              ? 'Attended'
              : hovered === 'missed'
                ? 'Missed'
                : `Target ${target}%`}
          </span>
        </div>
      </div>

      <div className="at-donut-legend">
        <button
          type="button"
          className={'at-donut-legend-item ' + (hovered === 'attended' ? 'active' : '')}
          onMouseEnter={() => setHovered('attended')}
          onMouseLeave={() => setHovered(null)}
          onFocus={() => setHovered('attended')}
          onBlur={() => setHovered(null)}>
          <span className={'at-legend-dot at-legend-dot--' + toneClass} />
          <span>Attended units</span>
          <strong>{conducted > 0 ? formatUnits(attended) : '—'}</strong>
        </button>
        <button
          type="button"
          className={'at-donut-legend-item ' + (hovered === 'missed' ? 'active' : '')}
          onMouseEnter={() => setHovered('missed')}
          onMouseLeave={() => setHovered(null)}
          onFocus={() => setHovered('missed')}
          onBlur={() => setHovered(null)}>
          <span className="at-legend-dot at-legend-dot--missed" />
          <span>Missed units</span>
          <strong>{conducted > 0 ? formatUnits(missed) : '—'}</strong>
        </button>
      </div>
    </div>
  );
});
