import test from 'node:test';
import assert from 'node:assert/strict';
import { usesPjaxLogin, usesTimetableDocumentGet } from '../lib/server/erp_pjax.ts';
import { readFileSync } from 'node:fs';

test('official ERP login POST uses PJAX request mode',()=>{
  assert.equal(usesPjaxLogin('POST','https://newerp.kluniversity.in/index.php?r=site%2Flogin'),true);
});
test('attendance and CAPTCHA requests never receive login PJAX marker',()=>{
  assert.equal(usesPjaxLogin('POST','https://newerp.kluniversity.in/index.php?r=studentattendance%2Fstudentdailyattendance%2Fcourselist'),false);
  assert.equal(usesPjaxLogin('GET','https://newerp.kluniversity.in/index.php?r=site%2Fcaptcha'),false);
  assert.equal(usesPjaxLogin('GET','https://newerp.kluniversity.in/index.php?r=site%2Flogin'),false);
});
test('external host and unexpected paths cannot enable PJAX',()=>{
  assert.equal(usesPjaxLogin('POST','https://evil.example/index.php?r=site%2Flogin'),false);
  assert.equal(usesPjaxLogin('POST','http://newerp.kluniversity.in/index.php?r=site%2Flogin'),false);
  assert.equal(usesPjaxLogin('POST','https://newerp.kluniversity.in/other?r=site%2Flogin'),false);
});
test('upstream fetch explicitly uses official PJAX header conditionally',()=>{
  const source=readFileSync(new URL('../lib/server/erp.ts',import.meta.url),'utf8');
  assert.match(source,/usesPjaxLogin\(method,target\)/);
  assert.match(source,/officialLoginPost \? \{'X-PJAX':'true'\}/);
  assert.match(source,/'X-PJAX':'true'/);
});

test('only fixed first-party timetable GET gets document-style request context',()=>{
  const route='https://newerp.kluniversity.in/index.php?r=timetables%2Funiversitymasteracademictimetableview%2Findividualstudenttimetableget&UniversityMasterAcademicTimetableView%5Bacademicyear%5D=29';
  assert.equal(usesTimetableDocumentGet('GET',route),true);
  assert.equal(usesTimetableDocumentGet('POST',route),false);
  assert.equal(usesTimetableDocumentGet('GET',route.replace('https:','http:')),false);
  assert.equal(usesTimetableDocumentGet('GET',route.replace('newerp.kluniversity.in','evil.example')),false);
  assert.equal(usesTimetableDocumentGet('GET','https://newerp.kluniversity.in/index.php?r=studentattendance%2Fstudentdailyattendance%2Fcourselist'),false);
  assert.equal(usesTimetableDocumentGet('GET','https://newerp.kluniversity.in/index.php?r=site%2Fcaptcha'),false);
});

test('upstream does not force PJAX/XHR for a timetable document GET',()=>{
  const source=readFileSync(new URL('../lib/server/erp.ts',import.meta.url),'utf8');
  assert.match(source,/usesTimetableDocumentGet\(method,target\)/);
  assert.match(source,/timetableDocumentGet\?\{/);
  assert.match(source,/'Accept':'text\/html,application\/xhtml\+xml,application\/xml/);
  const getBlock=source.slice(source.indexOf("} : {",source.indexOf("export async function upstream")),
    source.indexOf("}),",source.indexOf("export async function upstream"))+3);
  assert.doesNotMatch(getBlock,/'X-PJAX'\s*:/);
  assert.doesNotMatch(getBlock,/'X-Requested-With'\s*:/);
  assert.match(source,/usesPjaxLogin\(method,target\)/);
  assert.match(source,/officialLoginPost \? \{'X-PJAX':'true'\}/);
});

import { test as coursesPjaxTest } from 'node:test';
import coursesPjaxAssert from 'node:assert/strict';
import { usesCoursesDocumentGet } from '../lib/server/erp_pjax.ts';

coursesPjaxTest('usesCoursesDocumentGet matches only personal courses GET and erp.ts passes document headers', async () => {
  coursesPjaxAssert.equal(
    usesCoursesDocumentGet(
      'GET',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=2&per-page=20',
    ),
    true,
  );
  coursesPjaxAssert.equal(
    usesCoursesDocumentGet(
      'POST',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal',
    ),
    false,
  );
  coursesPjaxAssert.equal(
    usesCoursesDocumentGet(
      'GET',
      'https://evil.example/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal',
    ),
    false,
  );
  coursesPjaxAssert.equal(
    usesCoursesDocumentGet('GET', 'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi'),
    false,
  );

  const fs = await import('node:fs/promises');
  const erpSource = await fs.readFile(new URL('../lib/server/erp.ts', import.meta.url), 'utf8');
  coursesPjaxAssert.match(erpSource, /usesCoursesDocumentGet\(method,\s*target\)/);
  coursesPjaxAssert.match(erpSource, /viewprofileindi/);
});

import { test as profilePjaxTest } from 'node:test';
import profilePjaxAssert from 'node:assert/strict';
import { usesProfileDocumentGet } from '../lib/server/erp_pjax.ts';

profilePjaxTest('usesProfileDocumentGet matches only viewprofileindi GET and erp.ts passes document headers', async () => {
  profilePjaxAssert.equal(
    usesProfileDocumentGet(
      'GET',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi',
    ),
    true,
  );
  profilePjaxAssert.equal(
    usesProfileDocumentGet(
      'POST',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi',
    ),
    false,
  );
  profilePjaxAssert.equal(
    usesProfileDocumentGet(
      'GET',
      'https://evil.example/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi',
    ),
    false,
  );

  const fs = await import('node:fs/promises');
  const erpSource = await fs.readFile(new URL('../lib/server/erp.ts', import.meta.url), 'utf8');
  profilePjaxAssert.match(erpSource, /usesProfileDocumentGet\(method,\s*target\)/);
  const getBlock = erpSource.slice(
    erpSource.indexOf('} : {', erpSource.indexOf('export async function upstream')),
    erpSource.indexOf('}),', erpSource.indexOf('export async function upstream')) + 3,
  );
  profilePjaxAssert.doesNotMatch(getBlock, /'X-PJAX'\s*:/);
  profilePjaxAssert.doesNotMatch(getBlock, /'X-Requested-With'\s*:/);
});

import { test as discPjaxTest } from 'node:test';
import discPjaxAssert from 'node:assert/strict';
import { usesDisciplineDocumentGet } from '../lib/server/erp_pjax.ts';

discPjaxTest('usesDisciplineDocumentGet matches only personal discipline GET and erp.ts passes document headers', async () => {
  discPjaxAssert.equal(
    usesDisciplineDocumentGet(
      'GET',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentdisciplineinfo%2Ftab_index_personal',
    ),
    true,
  );
  discPjaxAssert.equal(
    usesDisciplineDocumentGet(
      'POST',
      'https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentdisciplineinfo%2Ftab_index_personal',
    ),
    false,
  );
  discPjaxAssert.equal(
    usesDisciplineDocumentGet(
      'GET',
      'https://evil.example/index.php?r=studentinfo%2Fstudentdisciplineinfo%2Ftab_index_personal',
    ),
    false,
  );

  const fs = await import('node:fs/promises');
  const erpSource = await fs.readFile(new URL('../lib/server/erp.ts', import.meta.url), 'utf8');
  discPjaxAssert.match(erpSource, /usesDisciplineDocumentGet\(method,\s*target\)/);
  const getBlock = erpSource.slice(
    erpSource.indexOf('} : {', erpSource.indexOf('export async function upstream')),
    erpSource.indexOf('}),', erpSource.indexOf('export async function upstream')) + 3,
  );
  discPjaxAssert.doesNotMatch(getBlock, /'X-PJAX'\s*:/);
  discPjaxAssert.doesNotMatch(getBlock, /'X-Requested-With'\s*:/);
});

import { test as paymentsPjaxTest } from 'node:test';
import paymentsPjaxAssert from 'node:assert/strict';
import { usesPaymentsDocumentGet, usesPaymentsSubRouteGet } from '../lib/server/erp_pjax.ts';

paymentsPjaxTest('usesPaymentsDocumentGet and usesPaymentsSubRouteGet restrict GET headers to verified first-party routes', () => {
  paymentsPjaxAssert.equal(
    usesPaymentsDocumentGet(
      'GET',
      'https://newerp.kluniversity.in/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders&page=2',
    ),
    true,
  );
  paymentsPjaxAssert.equal(
    usesPaymentsDocumentGet(
      'POST',
      'https://newerp.kluniversity.in/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders',
    ),
    false,
  );
  paymentsPjaxAssert.equal(
    usesPaymentsSubRouteGet(
      'GET',
      'https://newerp.kluniversity.in/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Freceipt&id=42',
    ),
    true,
  );
  paymentsPjaxAssert.equal(
    usesPaymentsSubRouteGet(
      'GET',
      'https://evil.example/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Freceipt&id=42',
    ),
    false,
  );
});
