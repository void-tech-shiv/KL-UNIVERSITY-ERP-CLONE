import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { totals,fmt } from '../lib/calculator.ts';
import { groupTimetableSessions } from '../lib/timetable_display.ts';

const overview=readFileSync(new URL('../screens/OverviewScreen.tsx',import.meta.url),'utf8');
const shell=readFileSync(new URL('../screens/AttendanceWorkspace.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');

test('Overview is the default post-login tab and existing sections still work',()=>{
  assert.match(shell,/useState<'overview'\|'attendance'\|'cgpa'\|'seating'\|'timetable'\|'profile'\|'payments'\|'settings'>\('overview'\)/);
  assert.match(shell,/>Overview<\/span>/);
  assert.match(shell,/view==='overview' \? <OverviewScreen/);
  assert.match(shell,/view==='cgpa' \? <CGPAScreen key=\{studentId\}\/>/);
  assert.match(shell,/view==='seating' \? <ExamSeatingScreen courseNames=\{courseNames\}\/>/);
  assert.match(shell,/view==='timetable' \? <TimetableScreen/);
  assert.match(shell,/onRefreshAttendance=\{syncAttendance\}/);
});
test('nickname greeting reads saved Settings and cannot be edited directly on Overview',()=>{
  assert.match(overview,/greeting\(now\.getHours\(\)\)/);
  assert.match(overview,/nickname \|\| studentName \|\| 'Student'/);
  assert.doesNotMatch(overview,/editingNickname|onNicknameChange|at-home-edit-nickname/);
  assert.match(overview,/onNavigate\('settings'\)/);
  assert.match(shell,/readStudentPreferences\(window\.localStorage,studentId\)/);
  assert.match(shell,/writeStudentPreferences\(window\.localStorage,studentId,clean\)/);
  assert.doesNotMatch(overview,/localStorage\.setItem\([^)]*(cgpa|grades|password|csrf|courses)/i);
});
test('CGPA is hidden by default, fetched only when Show is pressed, cleared on Hide',()=>{
  assert.match(overview,/const cgpaVisible=showCgpa/);
  assert.match(overview,/if\(!cgpaVisible\|\|!readyForCGPA\)return;/);
  assert.match(overview,/getJson\('\/api\/erp\/cgpa',controller\.signal\)/);
  assert.match(overview,/onCgpaVisibilityChange\(!cgpaVisible\)/);
  assert.match(overview,/aria-label=\{cgpaVisible\?'Hide CGPA':'Show CGPA'\}/);
  assert.match(overview,/\{!cgpaVisible\?'••••'/);
  assert.doesNotMatch(overview,/writeERP\(|sessionStorage\.setItem\(|IndexedDB/);
});
test('attendance uses weighted LTPS totals only for the selected academic year and semester',()=>{
  assert.match(overview,/attendance\.academicYear===year&&/);
  assert.match(overview,/attendance\.semester===semester\?attendance:null/);
  assert.match(overview,/shownAttendance\.courses\.map\(totals\)/);
  assert.match(overview,/onRefreshAttendance\(\)/);
  assert.match(overview,/shownAttendance\.cached\?'Saved snapshot/);
  const course={code:'TEST',name:'Synthetic subject',components:{
    L:{attended:2,conducted:2},P:{attended:1,conducted:2},S:{attended:1,conducted:2},
  }};
  const result=totals(course);
  assert.equal(result.a,2.75);
  assert.equal(result.t,3.5);
  assert.equal(fmt(result.percentage),'78.57%');
});
test('today class list filters real ERP days and groups repeated periods',()=>{
  assert.match(overview,/getJson\('\/api\/erp\/timetable\/terms'\)/);
  assert.match(overview,/getJson\('\/api\/erp\/timetable\?'\+params\.toString\(\)\)/);
  assert.match(overview,/groupTimetableSessions\(liveTimetable\.classes,localDay\)/);
  assert.match(overview,/sessionReferenceTime\(item,liveTimetable\.periodsInferred\)/);
  assert.match(overview,/liveTimetable\?\.periodsInferred/);
  const sample={day:'Mon',raw:'25CS2207E-L - S-3 - RoomNo-C107',courseCode:'25CS2207E',
    component:'L',section:'S-3',room:'C107'};
  const items=[{...sample,period:3},{...sample,period:4},
    {...sample,day:'Tue',period:3}];
  const monday=groupTimetableSessions(items,'Mon');
  assert.equal(monday.length,1);
  assert.equal(monday[0].periodCount,2);
});
test('active semester is shown read-only and upstream reads remain authenticated',()=>{
  assert.match(overview,/\{year\|\|'Not configured'\}/);
  assert.match(overview,/\{semester\|\|'Not configured'\}/);
  assert.match(overview,/at-home-session-value/);
  assert.doesNotMatch(overview,/<select|onYearChange|onSemesterChange/);
  assert.match(overview,/!canSync\|\|overviewBusy/);
  assert.match(overview,/await onRefreshAttendance\(\)/);
  assert.match(overview,/credentials:'same-origin',cache:'no-store'/);
  assert.doesNotMatch(overview,/mockTimetable|DEMO|const sampleCourses=/);
});
test('overview is responsive with accessible controls and privacy labels',()=>{
  assert.match(css,/\.at-home-stat-grid\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/@media\(max-width:1150px\)/);
  assert.match(css,/@media\(max-width:650px\)/);
  assert.match(css,/\.at-home-stat-grid\{grid-template-columns:1fr;gap:11px\}/);
  assert.match(overview,/aria-label="Current academic session"/);
  assert.match(overview,/aria-pressed=\{cgpaVisible\}/);
  assert.match(overview,/Your saved semester from Settings/);
});
