/**
 * Only the official student login POST is PJAX-enabled. The attendance
 * POST and CAPTCHA/image GET requests retain their observed headers.
 */
export function usesPjaxLogin(method: string, targetUrl: string): boolean {
  try {
    const target=new URL(targetUrl);
    return method.toUpperCase()==='POST' &&
      target.protocol==='https:' &&
      target.hostname==='newerp.kluniversity.in' &&
      target.pathname==='/index.php' &&
      target.searchParams.get('r')==='site/login';
  } catch {
    return false;
  }
}


/**
 * The student timetable results live at a browser-addressable GET URL.
 * Use a normal document-style GET rather than forcing PJAX/XHR; the
 * university may return a different fragment when X-PJAX is present.
 * Restrict this special request context to the exact first-party route.
 */
function matchesErpGetRoute(method: string, targetUrl: string, route: string): boolean {
  try {
    const target = new URL(targetUrl);
    return method.toUpperCase() === 'GET' &&
      target.protocol === 'https:' &&
      target.hostname === 'newerp.kluniversity.in' &&
      target.pathname === '/index.php' &&
      target.searchParams.get('r') === route;
  } catch {
    return false;
  }
}

export function usesAttendanceRegisterGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentattendance/studentdailyattendance/getindicregister',
  );
}

export function usesTimetableDocumentGet(method:string,targetUrl:string):boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'timetables/universitymasteracademictimetableview/individualstudenttimetableget',
  );
}

export function usesCoursesDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentcoursemappingmasterinfoview/tab_index_personal',
  );
}

export function usesProfileDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentprofileinfo/viewprofileindi',
  );
}

export function usesDisciplineDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentdisciplineinfo/tab_index_personal',
  );
}

export function usesPaymentsDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'feepayments/studentfeeorderdetailsinfo/my_fee_orders',
  );
}

export function usesInternalMarksDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentendexamresult/getstudentinternalmarks',
  );
}

export function usesInternalMarksSubRouteGet(method: string, targetUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    const route = target.searchParams.get('r') || '';
    const isAllowedPrefix =
      route.startsWith('studentinfo/') || route.startsWith('examsection/');
    return (
      method.toUpperCase() === 'GET' &&
      target.protocol === 'https:' &&
      target.hostname === 'newerp.kluniversity.in' &&
      target.pathname === '/index.php' &&
      isAllowedPrefix &&
      route !== 'studentinfo/studentendexamresult/getstudentinternalmarks' &&
      route !== 'studentinfo/studentprofileinfo/viewprofileindi' &&
      route !== 'studentinfo/studentdisciplineinfo/tab_index_personal' &&
      route !== 'studentinfo/studentcoursemappingmasterinfoview/tab_index_personal' &&
      route !== 'studentinfo/studentcoursemappingmasterinfoview/getstudentcourseshandouts' &&
      route !== 'studentinfo/studentcoursemappingmasterinfoview/viewhandout'
    );
  } catch {
    return false;
  }
}

export function usesHandoutsDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentcoursemappingmasterinfoview/getstudentcourseshandouts',
  );
}

export function usesHandoutsByIdPost(method: string, targetUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    return (
      method.toUpperCase() === 'POST' &&
      target.protocol === 'https:' &&
      target.hostname === 'newerp.kluniversity.in' &&
      target.pathname === '/index.php' &&
      target.searchParams.get('r') ===
        'studentinfo/studentcoursemappingmasterinfoview/getstudentcourseshandoutsbyid'
    );
  } catch {
    return false;
  }
}

export function usesHandoutDetailGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'studentinfo/studentcoursemappingmasterinfoview/viewhandout',
  );
}

export function usesPaymentsSubRouteGet(method: string, targetUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    const route = target.searchParams.get('r') || '';
    return (
      method.toUpperCase() === 'GET' &&
      target.protocol === 'https:' &&
      target.hostname === 'newerp.kluniversity.in' &&
      target.pathname === '/index.php' &&
      route.startsWith('feepayments/') &&
      route !== 'feepayments/studentfeeorderdetailsinfo/my_fee_orders'
    );
  } catch {
    return false;
  }
}

export function usesOutpassListDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'hostel/hostel-student-outpass-requests-info/my_outpass_list',
  );
}

export function usesOutpassHourlyDocumentGet(method: string, targetUrl: string): boolean {
  return matchesErpGetRoute(
    method,
    targetUrl,
    'hostel/hostel-student-outpass-requests-info/apply_outpass',
  );
}
