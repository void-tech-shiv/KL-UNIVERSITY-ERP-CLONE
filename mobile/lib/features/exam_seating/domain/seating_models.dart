import '../../../core/domain/scheduling_engine.dart';

class SeatRecord {
  const SeatRecord({
    required this.refId,
    required this.examDate,
    required this.examType,
    required this.examSlot,
    required this.courseCode,
    required this.roomNo,
    this.startTime,
    this.endTime,
    this.cancelled = false,
  });

  final String refId;
  final String examDate;
  final String examType;
  final String examSlot;
  final String courseCode;
  final String roomNo;
  final String? startTime;
  final String? endTime;
  final bool cancelled;

  ExamDateCategory get dateCategory => SchedulingEngine.classifyExamByDate(examDate);

  factory SeatRecord.fromJson(Map<String, dynamic> json) => SeatRecord(
        refId: json['refId']?.toString() ?? '',
        examDate: json['examDate']?.toString() ?? '',
        examType: json['examType']?.toString() ?? '',
        examSlot: json['examSlot']?.toString() ?? '',
        courseCode: json['courseCode']?.toString() ?? '',
        roomNo: json['roomNo']?.toString() ?? '',
        startTime: json['startTime']?.toString(),
        endTime: json['endTime']?.toString(),
        cancelled: json['cancelled'] == true,
      );
}

class SeatingReport {
  const SeatingReport({required this.records, required this.count});
  final List<SeatRecord> records;
  final int count;

  factory SeatingReport.fromJson(Map<String, dynamic> json) => SeatingReport(
        records: (json['records'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(SeatRecord.fromJson)
            .toList(),
        count: (json['count'] as num?)?.toInt() ?? 0,
      );
}
