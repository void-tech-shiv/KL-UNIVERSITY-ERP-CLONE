"""Synthetic development/demo student profile service (never exposes real student data)."""
from math import ceil
from typing import Any

LTPS_ORDER = {"L": 0, "T": 1, "P": 2, "S": 3}
SEM_PRIORITY = {"Summer Term": 3, "Even Sem": 2, "Odd Sem": 1}

DEV_NOTE = (
    "Demo/development profile fixture: internal ERP sub-tabs for viewprofileindi "
    "have not been verified upstream."
)

SAMPLE_PROFILE_COURSES: list[dict[str, Any]] = [
    {"id": "c-1", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2101", "courseName": "Data Structures & Algorithms", "ltps": "L", "section": "S-12", "facultyName": "Dr. Kavitha Rao"},
    {"id": "c-2", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2101", "courseName": "Data Structures & Algorithms", "ltps": "T", "section": "S-12", "facultyName": "Prof. Nikhil Verma"},
    {"id": "c-3", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2101", "courseName": "Data Structures & Algorithms", "ltps": "P", "section": "S-12", "facultyName": "Prof. Nikhil Verma"},
    {"id": "c-4", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2103", "courseName": "Operating Systems", "ltps": "L", "section": "S-04", "facultyName": "Dr. Rajeshwar Reddy"},
    {"id": "c-5", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2103", "courseName": "Operating Systems", "ltps": "P", "section": "S-04", "facultyName": "Ms. Ananya Nair"},
    {"id": "c-6", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2105", "courseName": "Database Management Systems", "ltps": "L", "section": "S-08", "facultyName": "Dr. Suresh Babu"},
    {"id": "c-7", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2105", "courseName": "Database Management Systems", "ltps": "P", "section": "S-08", "facultyName": "Mr. Karthik Iyer"},
    {"id": "c-8", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24MA2102", "courseName": "Discrete Mathematics", "ltps": "L", "section": "S-02", "facultyName": "Dr. Meenakshi Sundaram"},
    {"id": "c-9", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24CS2107", "courseName": "Computer Networks", "ltps": "L", "section": "S-10", "facultyName": "Dr. Farhan Siddiqui"},
    {"id": "c-10", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24SD2101", "courseName": "Technical Skill Development", "ltps": "S", "section": "S-03", "facultyName": "Mr. Vivek Joshi"},
    {"id": "c-11", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Even Sem", "courseCode": "24UC2104", "courseName": "Design Thinking & Innovation", "ltps": "L", "section": "S-06", "facultyName": "Dr. Shalini Kulkarni"},
    {"id": "c-12", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Odd Sem", "courseCode": "24CS1201", "courseName": "Object Oriented Programming", "ltps": "L", "section": "S-05", "facultyName": "Dr. Pradeep Chandra"},
    {"id": "c-13", "year": "2nd Year", "academicYear": "2025-2026", "semester": "Odd Sem", "courseCode": "24CS1201", "courseName": "Object Oriented Programming", "ltps": "P", "section": "S-05", "facultyName": "Ms. Sneha Kapoor"},
]


def get_profile_overview(student_id: str) -> dict[str, Any]:
    return {
        "source": "dev-mock",
        "upstreamVerified": False,
        "upstreamNote": DEV_NOTE,
        "profile": {
            "photoUrl": None,
            "fullName": "Demo Student",
            "universityId": student_id,
            "email": "demo.student@example.invalid",
            "dateOfBirth": "2005-05-14",
            "admissionDate": "2024-08-01",
        },
    }


def get_profile_discipline() -> dict[str, Any]:
    return {
        "source": "dev-mock",
        "upstreamVerified": False,
        "upstreamNote": DEV_NOTE,
        "confirmedNoRecords": True,
        "records": [],
    }


def get_profile_courses(
    search: str = "",
    academic_year: str | None = None,
    semester: str | None = None,
    ltps: str = "ALL",
    page: int = 1,
    page_size: int = 6,
) -> dict[str, Any]:
    years = sorted({c["academicYear"] for c in SAMPLE_PROFILE_COURSES}, reverse=True)
    semesters = sorted(
        {c["semester"] for c in SAMPLE_PROFILE_COURSES},
        key=lambda s: (-SEM_PRIORITY.get(s, 0), s),
    )
    study_years = sorted({c["year"] for c in SAMPLE_PROFILE_COURSES}, reverse=True)
    current_year = years[0] if years else ""
    current_sem = semesters[0] if semesters else ""
    unique_codes = {c["courseCode"] for c in SAMPLE_PROFILE_COURSES if c.get("courseCode")}
    current_sem_codes = {
        c["courseCode"]
        for c in SAMPLE_PROFILE_COURSES
        if c["academicYear"] == current_year and c["semester"] == current_sem
    }
    stats = {
        "totalUniqueCourses": len(unique_codes),
        "totalLtpsRecords": len(SAMPLE_PROFILE_COURSES),
        "currentSemesterCourses": len(current_sem_codes),
        "academicYearsAvailable": len(years),
    }
    pagination = {
        "pagesFetched": 1,
        "totalSourcePages": 1,
        "maxPages": 10,
        "totalSourceItems": len(SAMPLE_PROFILE_COURSES),
        "duplicateRowsRemoved": 0,
        "exceededMaxPages": False,
    }

    target_year = current_year if academic_year is None else academic_year.strip()
    target_sem = current_sem if semester is None else semester.strip()
    target_ltps = ltps.strip().upper() or "ALL"
    term = search.strip().lower()

    filtered: list[dict[str, Any]] = []
    for row in SAMPLE_PROFILE_COURSES:
        if target_year and target_year != "all" and row["academicYear"] != target_year:
            continue
        if target_sem and target_sem != "all" and row["semester"] != target_sem:
            continue
        if target_ltps != "ALL" and row["ltps"] != target_ltps:
            continue
        if term:
            hay = f"{row['courseCode']} {row['courseName']} {row['facultyName']} {row['section']}".lower()
            if term not in hay:
                continue
        filtered.append(row)

    grouped_map: dict[str, dict[str, Any]] = {}
    for row in filtered:
        key = f"{row['academicYear']}|{row['semester']}|{row['courseCode']}"
        comp = {
            "id": row["id"],
            "ltps": row["ltps"],
            "section": row["section"],
            "facultyName": row["facultyName"],
            "year": row["year"],
        }
        if key in grouped_map:
            grouped_map[key]["components"].append(comp)
        else:
            grouped_map[key] = {
                "groupKey": key,
                "year": row["year"],
                "academicYear": row["academicYear"],
                "semester": row["semester"],
                "courseCode": row["courseCode"],
                "courseName": row["courseName"],
                "components": [comp],
            }

    groups = list(grouped_map.values())
    for g in groups:
        g["components"].sort(key=lambda c: (LTPS_ORDER.get(c["ltps"], 9), c["section"]))
    groups.sort(
        key=lambda g: (
            g["academicYear"],
            SEM_PRIORITY.get(g["semester"], 0),
        ),
        reverse=True,
    )

    clamped_size = max(1, min(50, page_size))
    total_groups = len(groups)
    total_pages = max(1, ceil(total_groups / clamped_size))
    clamped_page = max(1, min(page, total_pages))
    start = (clamped_page - 1) * clamped_size
    paged_groups = groups[start : start + clamped_size]
    paged_ids = {c["id"] for g in paged_groups for c in g["components"]}
    paged_rows = [r for r in filtered if r["id"] in paged_ids]

    return {
        "source": "dev-mock",
        "upstreamVerified": False,
        "upstreamNote": DEV_NOTE,
        "currentAcademicYear": current_year,
        "currentSemester": current_sem,
        "availableYears": years,
        "availableSemesters": semesters,
        "availableStudyYears": study_years,
        "stats": stats,
        "pagination": pagination,
        "totalRows": len(filtered),
        "totalGroups": total_groups,
        "page": clamped_page,
        "pageSize": clamped_size,
        "totalPages": total_pages,
        "courses": paged_rows,
        "groups": paged_groups,
    }
