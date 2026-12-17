# Web application

Run these commands from `frontend/` with Node.js 22 and npm.

```sh
npm install
npm run dev
```

Open [localhost:3000](http://localhost:3000). Review [.env.example](.env.example) for local configuration. A missing ERP configuration can leave login unavailable. The Python demo is independent.

## Follow a request

1. [page.tsx](app/page.tsx) checks the session and renders login or the signed-in workspace.
2. [AttendanceWorkspace](screens/AttendanceWorkspace.tsx) owns navigation and the attendance view. The other five tabs live beside it in [screens](screens/).
3. [Client helpers](lib/client/) manage preferences, cached attendance and session expiry. [Shared calculations](lib/calculator.ts) and [timetable formatting](lib/timetable_display.ts) live directly in `lib/`.
4. Each [ERP API folder](app/api/erp/) contains a route handler. [Server helpers](lib/server/) handle ERP transport, verification and parsing.

| Feature | Routes |
| --- | --- |
| Authentication | [Session](app/api/erp/session/route.ts) · [Challenge](app/api/erp/challenge/route.ts) · [Login](app/api/erp/login/route.ts) · [Logout](app/api/erp/logout/route.ts) |
| Attendance | [Terms](app/api/erp/terms/route.ts) · [Attendance](app/api/erp/attendance/route.ts) |
| Academics | [Grades](app/api/erp/cgpa/route.ts) · [Seating](app/api/erp/seating/route.ts) |
| Schedule | [Terms](app/api/erp/timetable/terms/route.ts) · [Timetable](app/api/erp/timetable/route.ts) |

## Checks

```sh
npm run test:redirect
npm run typecheck
npm run build
```

[Tests](tests/) cover both API logic and screen wiring. Update path assertions when moving a screen.
