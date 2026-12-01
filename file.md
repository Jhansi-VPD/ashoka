flowchart TD
    A[Configure Academic Year, Semester, Subjects] --> B[Create Examination]
    B --> C[Open Registration Window]
    C --> D[Student Submits Registration]
    D --> E{Registration and Fee Valid?}
    E -- No --> F[Reject or Hold for Correction]
    E -- Yes --> G[Evaluate Subject-wise Eligibility]
    G --> H{Eligible?}
    H -- No --> I[Flag Shortage / Condonation / Override]
    I --> J{Approved Exception and Payment?}
    J -- No --> K[Do Not Generate Hall Ticket]
    J -- Yes --> L[Update Eligibility]
    H -- Yes --> L
    L --> M[Generate Draft Timetable, Shifts, Seating]
    M --> N[Validate Clashes, Capacity, Special Cases]
    N --> O{Approved by Examination Staff?}
    O -- No --> P[Adjust and Regenerate]
    P --> M
    O -- Yes --> Q[Publish Schedule and Hall Ticket]
    Q --> R[Enter or Import Marks]
    R --> S[Validate and Review Results]
    S --> T{Results Approved?}
    T -- No --> U[Correct and Revalidate]
    U --> R
    T -- Yes --> V[Release Results]
    V --> W[Publish Marks Memo and Circular]
    W --> Y[Notify Student and Preserve History]
