# Ashoka CMS - Workflow Diagrams

## Timetable Creation to Publication
```
[Examination Admin] -> Create Draft (Manual/Import/Auto)
        -> Validate (conflict check)
        -> Submit for Approval
[Super Admin] -> Review + Approve/Return
        -> Publish (immutable version)
[Backend] -> Notify affected Students & Faculty
[Student Dashboard] -> Shows published timetable
[Faculty Dashboard] -> Shows assigned classes
```

## Fee Payment to Examination Clearance
```
[Accounts] -> Assign Fee Structure
[Student] -> Makes Payment
[Accounts] -> Verifies Payment -> Issues Receipt
[Examination] -> Checks fee clearance for hall ticket eligibility
```

## Examination Registration to Hall Ticket
```
[Student] -> Registers for Examination
[Examination] -> Validates eligibility (attendance, fees)
[Examination] -> Generates Hall Ticket
[Student] -> Views Hall Ticket & Seating
```

## Timetable Conflict Validation
Conflict types: FACULTY_CLASH, ROOM_CLASH, BATCH_CLASH, NON_CONSECUTIVE_LAB, FACULTY_INACTIVE, SUBJECT_NOT_MAPPED, PERIOD_OVERLAP, BREAK_OVERLAP, HOLIDAY_CONFLICT.
```