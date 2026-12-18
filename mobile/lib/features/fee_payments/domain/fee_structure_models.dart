class OverallDueItem {
  const OverallDueItem({
    required this.key,
    required this.label,
    required this.dueMinor,
    required this.currency,
  });

  final String key;
  final String label;
  final int? dueMinor;
  final String currency;

  factory OverallDueItem.fromJson(Map<String, dynamic> json) => OverallDueItem(
        key: json['key']?.toString() ?? '',
        label: json['label']?.toString() ?? '',
        dueMinor: (json['dueMinor'] as num?)?.toInt(),
        currency: json['currency']?.toString() ?? 'INR',
      );
}

class SemesterFeeRecord {
  const SemesterFeeRecord({
    required this.id,
    required this.academicYear,
    required this.yearOfStudy,
    required this.semester,
    this.totalWithoutConcessionMinor,
    this.totalConcessionMinor,
    this.toPayMinor,
    this.paidMinor,
    this.dueMinor,
    required this.receiptDetails,
    required this.currency,
  });

  final String id;
  final String academicYear;
  final String yearOfStudy;
  final String semester;
  final int? totalWithoutConcessionMinor;
  final int? totalConcessionMinor;
  final int? toPayMinor;
  final int? paidMinor;
  final int? dueMinor;
  final String receiptDetails;
  final String currency;

  factory SemesterFeeRecord.fromJson(Map<String, dynamic> json) =>
      SemesterFeeRecord(
        id: json['id']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        yearOfStudy: json['yearOfStudy']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        totalWithoutConcessionMinor:
            (json['totalWithoutConcessionMinor'] as num?)?.toInt(),
        totalConcessionMinor: (json['totalConcessionMinor'] as num?)?.toInt(),
        toPayMinor: (json['toPayMinor'] as num?)?.toInt(),
        paidMinor: (json['paidMinor'] as num?)?.toInt(),
        dueMinor: (json['dueMinor'] as num?)?.toInt(),
        receiptDetails: json['receiptDetails']?.toString() ?? '',
        currency: json['currency']?.toString() ?? 'INR',
      );
}

class HostelFeeRecord {
  const HostelFeeRecord({
    required this.id,
    required this.academicYear,
    required this.yearOfStudy,
    required this.semester,
    required this.campusName,
    required this.roomType,
    this.roomRentMinor,
    this.roomRegistrationFeeMinor,
    this.electricityDepositMinor,
    this.messFeeMinor,
    this.toPayMinor,
    this.paidMinor,
    this.feeWaiverMinor,
    this.dueMinor,
    required this.receiptDetails,
    required this.currency,
  });

  final String id;
  final String academicYear;
  final String yearOfStudy;
  final String semester;
  final String campusName;
  final String roomType;
  final int? roomRentMinor;
  final int? roomRegistrationFeeMinor;
  final int? electricityDepositMinor;
  final int? messFeeMinor;
  final int? toPayMinor;
  final int? paidMinor;
  final int? feeWaiverMinor;
  final int? dueMinor;
  final String receiptDetails;
  final String currency;

  factory HostelFeeRecord.fromJson(Map<String, dynamic> json) => HostelFeeRecord(
        id: json['id']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        yearOfStudy: json['yearOfStudy']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        campusName: json['campusName']?.toString() ?? '',
        roomType: json['roomType']?.toString() ?? '',
        roomRentMinor: (json['roomRentMinor'] as num?)?.toInt(),
        roomRegistrationFeeMinor:
            (json['roomRegistrationFeeMinor'] as num?)?.toInt(),
        electricityDepositMinor:
            (json['electricityDepositMinor'] as num?)?.toInt(),
        messFeeMinor: (json['messFeeMinor'] as num?)?.toInt(),
        toPayMinor: (json['toPayMinor'] as num?)?.toInt(),
        paidMinor: (json['paidMinor'] as num?)?.toInt(),
        feeWaiverMinor: (json['feeWaiverMinor'] as num?)?.toInt(),
        dueMinor: (json['dueMinor'] as num?)?.toInt(),
        receiptDetails: json['receiptDetails']?.toString() ?? '',
        currency: json['currency']?.toString() ?? 'INR',
      );
}

class TransportFeeRecord {
  const TransportFeeRecord({
    required this.id,
    required this.academicYear,
    required this.yearOfStudy,
    required this.semester,
    this.toPayMinor,
    this.paidMinor,
    this.feeWaiverMinor,
    this.dueMinor,
    required this.receiptDetails,
    required this.currency,
  });

  final String id;
  final String academicYear;
  final String yearOfStudy;
  final String semester;
  final int? toPayMinor;
  final int? paidMinor;
  final int? feeWaiverMinor;
  final int? dueMinor;
  final String receiptDetails;
  final String currency;

  factory TransportFeeRecord.fromJson(Map<String, dynamic> json) =>
      TransportFeeRecord(
        id: json['id']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        yearOfStudy: json['yearOfStudy']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        toPayMinor: (json['toPayMinor'] as num?)?.toInt(),
        paidMinor: (json['paidMinor'] as num?)?.toInt(),
        feeWaiverMinor: (json['feeWaiverMinor'] as num?)?.toInt(),
        dueMinor: (json['dueMinor'] as num?)?.toInt(),
        receiptDetails: json['receiptDetails']?.toString() ?? '',
        currency: json['currency']?.toString() ?? 'INR',
      );
}

class FineFeeRecord {
  const FineFeeRecord({
    required this.id,
    required this.academicYear,
    required this.yearOfStudy,
    required this.semester,
    required this.toPayList,
    this.toPayMinor,
    this.paidMinor,
    this.dueMinor,
    required this.receiptDetails,
    required this.currency,
  });

  final String id;
  final String academicYear;
  final String yearOfStudy;
  final String semester;
  final String toPayList;
  final int? toPayMinor;
  final int? paidMinor;
  final int? dueMinor;
  final String receiptDetails;
  final String currency;

  factory FineFeeRecord.fromJson(Map<String, dynamic> json) => FineFeeRecord(
        id: json['id']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        yearOfStudy: json['yearOfStudy']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        toPayList: json['toPayList']?.toString() ?? '—',
        toPayMinor: (json['toPayMinor'] as num?)?.toInt(),
        paidMinor: (json['paidMinor'] as num?)?.toInt(),
        dueMinor: (json['dueMinor'] as num?)?.toInt(),
        receiptDetails: json['receiptDetails']?.toString() ?? '',
        currency: json['currency']?.toString() ?? 'INR',
      );
}

class FeeStructureSummary {
  const FeeStructureSummary({
    required this.currency,
    this.totalPayableMinor,
    this.totalPaidMinor,
    this.totalOutstandingMinor,
    this.totalConcessionMinor,
  });

  final String currency;
  final int? totalPayableMinor;
  final int? totalPaidMinor;
  final int? totalOutstandingMinor;
  final int? totalConcessionMinor;

  factory FeeStructureSummary.fromJson(Map<String, dynamic> json) =>
      FeeStructureSummary(
        currency: json['currency']?.toString() ?? 'INR',
        totalPayableMinor: (json['totalPayableMinor'] as num?)?.toInt(),
        totalPaidMinor: (json['totalPaidMinor'] as num?)?.toInt(),
        totalOutstandingMinor: (json['totalOutstandingMinor'] as num?)?.toInt(),
        totalConcessionMinor: (json['totalConcessionMinor'] as num?)?.toInt(),
      );
}

class FeeStructureReport {
  const FeeStructureReport({
    required this.primaryCurrency,
    required this.availableYears,
    required this.availableSemesters,
    required this.overallDues,
    required this.semesterFees,
    required this.hostelFees,
    required this.transportFees,
    required this.fines,
    required this.summary,
  });

  final String primaryCurrency;
  final List<String> availableYears;
  final List<String> availableSemesters;
  final List<OverallDueItem> overallDues;
  final List<SemesterFeeRecord> semesterFees;
  final List<HostelFeeRecord> hostelFees;
  final List<TransportFeeRecord> transportFees;
  final List<FineFeeRecord> fines;
  final FeeStructureSummary summary;

  factory FeeStructureReport.fromJson(Map<String, dynamic> json) =>
      FeeStructureReport(
        primaryCurrency: json['primaryCurrency']?.toString() ?? 'INR',
        availableYears: (json['availableYears'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        availableSemesters: (json['availableSemesters'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        overallDues: (json['overallDues'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(OverallDueItem.fromJson)
            .toList(),
        semesterFees: (json['semesterFees'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(SemesterFeeRecord.fromJson)
            .toList(),
        hostelFees: (json['hostelFees'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HostelFeeRecord.fromJson)
            .toList(),
        transportFees: (json['transportFees'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(TransportFeeRecord.fromJson)
            .toList(),
        fines: (json['fines'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(FineFeeRecord.fromJson)
            .toList(),
        summary: FeeStructureSummary.fromJson(
          json['summary'] as Map<String, dynamic>? ?? const {},
        ),
      );
}
