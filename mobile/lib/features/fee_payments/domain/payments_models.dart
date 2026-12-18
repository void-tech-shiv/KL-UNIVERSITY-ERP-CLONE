class PaymentActionAvailability {
  const PaymentActionAvailability({
    this.hasDetails = false,
    this.detailsToken,
    this.hasStatus = false,
    this.statusToken,
    this.hasReceipt = false,
    this.receiptToken,
  });

  final bool hasDetails;
  final String? detailsToken;
  final bool hasStatus;
  final String? statusToken;
  final bool hasReceipt;
  final String? receiptToken;

  factory PaymentActionAvailability.fromJson(Map<String, dynamic> json) =>
      PaymentActionAvailability(
        hasDetails: json['hasDetailsLabel'] == true,
        detailsToken: json['detailsToken']?.toString(),
        hasStatus: json['hasStatusLabel'] == true,
        statusToken: json['statusToken']?.toString(),
        hasReceipt: json['hasReceiptLabel'] == true,
        receiptToken: json['receiptToken']?.toString(),
      );
}

class PaymentTransaction {
  const PaymentTransaction({
    required this.id,
    required this.orderNumber,
    required this.academicYear,
    required this.semester,
    required this.studyYear,
    required this.head,
    required this.subHead,
    required this.gatewayName,
    required this.currency,
    required this.amountRaw,
    this.amountMinor,
    required this.orderDate,
    this.orderTimestamp,
    required this.rawStatus,
    required this.statusCategory,
    required this.statusLabel,
    required this.gatewayRefNo,
    required this.actions,
  });

  final String id;
  final String orderNumber;
  final String academicYear;
  final String semester;
  final String studyYear;
  final String head;
  final String subHead;
  final String gatewayName;
  final String currency;
  final String amountRaw;
  final int? amountMinor;
  final String orderDate;
  final int? orderTimestamp;
  final String rawStatus;
  final String statusCategory;
  final String statusLabel;
  final String gatewayRefNo;
  final PaymentActionAvailability actions;

  factory PaymentTransaction.fromJson(Map<String, dynamic> json) =>
      PaymentTransaction(
        id: json['id']?.toString() ?? '',
        orderNumber: json['orderNumber']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        studyYear: json['studyYear']?.toString() ?? '',
        head: json['head']?.toString() ?? '',
        subHead: json['subHead']?.toString() ?? '',
        gatewayName: json['gatewayName']?.toString() ?? '',
        currency: json['currency']?.toString() ?? 'INR',
        amountRaw: json['amountRaw']?.toString() ?? '',
        amountMinor: (json['amountMinor'] as num?)?.toInt(),
        orderDate: json['orderDate']?.toString() ?? '',
        orderTimestamp: (json['orderTimestamp'] as num?)?.toInt(),
        rawStatus: json['rawStatus']?.toString() ?? '',
        statusCategory: json['statusCategory']?.toString() ?? 'unknown',
        statusLabel: json['statusLabel']?.toString() ?? 'Unknown',
        gatewayRefNo: json['gatewayRefNo']?.toString() ?? '',
        actions: PaymentActionAvailability.fromJson(
          json['actions'] as Map<String, dynamic>? ?? const {},
        ),
      );
}

class PaymentSummaryStats {
  const PaymentSummaryStats({
    required this.primaryCurrency,
    required this.totalPaidMinor,
    required this.currentAcademicYearPaidMinor,
    required this.currentAcademicYearLabel,
    required this.successfulCount,
    required this.pendingCount,
    required this.failedOrAbortedCount,
  });

  final String primaryCurrency;
  final int totalPaidMinor;
  final int currentAcademicYearPaidMinor;
  final String currentAcademicYearLabel;
  final int successfulCount;
  final int pendingCount;
  final int failedOrAbortedCount;

  factory PaymentSummaryStats.fromJson(Map<String, dynamic> json) =>
      PaymentSummaryStats(
        primaryCurrency: json['primaryCurrency']?.toString() ?? 'INR',
        totalPaidMinor: (json['totalPaidMinor'] as num?)?.toInt() ?? 0,
        currentAcademicYearPaidMinor:
            (json['currentAcademicYearPaidMinor'] as num?)?.toInt() ?? 0,
        currentAcademicYearLabel:
            json['currentAcademicYearLabel']?.toString() ?? '',
        successfulCount: (json['successfulCount'] as num?)?.toInt() ?? 0,
        pendingCount: (json['pendingCount'] as num?)?.toInt() ?? 0,
        failedOrAbortedCount:
            (json['failedOrAbortedCount'] as num?)?.toInt() ?? 0,
      );
}

class PaymentsReport {
  const PaymentsReport({
    required this.complete,
    required this.confirmedNoRecords,
    this.partialError,
    required this.availableYears,
    required this.availableSemesters,
    required this.availableGateways,
    this.summary,
    required this.records,
  });

  final bool complete;
  final bool confirmedNoRecords;
  final String? partialError;
  final List<String> availableYears;
  final List<String> availableSemesters;
  final List<String> availableGateways;
  final PaymentSummaryStats? summary;
  final List<PaymentTransaction> records;

  factory PaymentsReport.fromJson(Map<String, dynamic> json) => PaymentsReport(
        complete: json['complete'] != false,
        confirmedNoRecords: json['confirmedNoRecords'] == true,
        partialError: json['partialError']?.toString(),
        availableYears: (json['availableYears'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        availableSemesters: (json['availableSemesters'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        availableGateways: (json['availableGateways'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        summary: json['summary'] is Map<String, dynamic>
            ? PaymentSummaryStats.fromJson(
                json['summary'] as Map<String, dynamic>,
              )
            : null,
        records: (json['records'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(PaymentTransaction.fromJson)
            .toList(),
      );
}

class PaymentDetailEntry {
  const PaymentDetailEntry({required this.label, required this.value});
  final String label;
  final String value;

  factory PaymentDetailEntry.fromJson(Map<String, dynamic> json) =>
      PaymentDetailEntry(
        label: json['label']?.toString() ?? '',
        value: json['value']?.toString() ?? '',
      );
}
