# Clinic App — Appointments System Diagrams & Entity Relationships

---

## 1. Overall Data Flow

```mermaid
flowchart LR
    UI["UI Components"] -->|React Query mutation| Hook["Hooks (useAppointments, useAppointmentRequests, useFollowUpActions)"]
    Hook -->|supabase.rpc()| RPC["Supabase RPC Functions"]
    RPC -->|JSON response| Hook
    Hook -->|invalidateQueries| UI
    Hook -->|fire-and-forget| PushFn["Edge Fn: send-push-notification"]
    PushFn -->|FCM| Client["Client Device"]
    Cron["Cron / Edge Fn: process-appointment-timers"] -->|RPC queries| RPC
    Cron -->|invoke| PushFn
```

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    PET ||--o{ APPOINTMENT : "patient_id"
    CLINIC ||--o{ APPOINTMENT : "clinic_id"
    USER ||--o{ APPOINTMENT : "user_id (owner)"
    APPOINTMENT ||--o| APPOINTMENT : "rebook_follow_up links original"

    APPOINTMENT {
        uuid id PK
        uuid pet_id FK
        uuid clinic_id FK
        uuid user_id FK
        date appointment_date
        time appointment_time
        text service_type
        text status
        boolean is_follow_up
        text owner_confirmation_status
        text cancellation_reason
        text cancellation_source
        text notes
        timestamp created_at
        timestamp updated_at
        timestamp responded_at
    }

    APPOINTMENT_REQUEST {
        uuid id PK
        uuid clinic_id FK
        uuid pet_id FK
        uuid owner_id FK
        text pet_name
        text owner_name
        text owner_phone
        text owner_email
        text service_type
        text status
        text preferred_date
        text preferred_time_slot
        text notes
        text rejection_reason
        text approved_date
        text approved_time
        uuid assigned_staff_id
        timestamp created_at
        timestamp updated_at
        timestamp responded_at
    }

    PET {
        uuid id PK
        uuid owner_id FK
        text name
        text species
        text breed
        text color
        text gender
        integer age
        numeric weight
        text status
        text owner_name
        timestamp last_visit
    }

    CLINIC {
        uuid id PK
        text name
        text address
        text phone
        text type
        text status
        text services
        text working_hours
        text working_days
    }

    USER {
        uuid id PK
        text email
        text name
        text phone
    }
```

---

## 3. Approve / Reject Client Booking — Sequence Diagram

```mermaid
sequenceDiagram
    participant Staff as Clinic Staff
    participant UI as RequestsList
    participant Hook as useRespondToRequest
    participant RPC as respond_to_appointment_request
    participant Push as send-push-notification
    participant Owner as Pet Owner

    Staff->>UI: Click Approve / Reject
    UI->>UI: Open Dialog (date/time or reason)
    Staff->>UI: Confirm
    UI->>Hook: mutate({ requestId, action, ... })
    Hook->>RPC: supabase.rpc("respond_to_appointment_request", params)
    RPC-->>Hook: { success: true }
    Hook->>Hook: invalidateQueries (requests, appointments, stats, activity)
    Hook->>UI: toast.success
    Hook->>Push: supabase.functions.invoke (fire-and-forget)
    Push->>Owner: FCM push notification
    Note over Push,Owner: Failure silently caught
```

---

## 4. Create Follow-Up — Sequence Diagram

```mermaid
sequenceDiagram
    participant Staff as Clinic Staff
    participant UI as BookFollowUpDialog / RebookDialog
    participant RPC as create_clinic_appointment / rebook_follow_up
    participant Push as send-push-notification
    participant Owner as Pet Owner

    Staff->>UI: Open dialog, select date/time/service
    Staff->>UI: Submit
    UI->>RPC: supabase.rpc(params with is_follow_up=true)
    RPC-->>UI: { success: true, data }
    UI->>UI: invalidateQueries (appointments, follow-ups, stats)
    UI->>UI: toast.success, close dialog
    UI->>Push: invoke send-push-notification (fire-and-forget)
    Push->>Owner: FCM notification
```

---

## 5. Client Accepts / Declines Follow-Up — Sequence Diagram

```mermaid
sequenceDiagram
    participant Owner as Pet Owner (Client App)
    participant RPC as respond_to_follow_up
    participant DB as Database
    participant Clinic as Clinic UI (polling)

    Owner->>RPC: accept or decline (with optional reason)
    RPC->>DB: UPDATE owner_confirmation_status
    DB-->>RPC: success
    Note over Clinic: React Query polls on window focus / interval
    Clinic->>DB: get_clinic_follow_ups
    DB-->>Clinic: Updated follow-ups with new status
    Clinic->>Clinic: Re-render FollowUpCard with new badge
```

---

## 6. Reschedule Follow-Up — Sequence Diagram

```mermaid
sequenceDiagram
    participant Staff as Clinic Staff
    participant UI as RescheduleFollowUpDialog
    participant Hook as useRescheduleFollowUp
    participant RPC as update_clinic_appointment
    participant Push as send-push-notification
    participant Owner as Pet Owner

    Staff->>UI: Open reschedule dialog
    Staff->>UI: Select new date + time, submit
    UI->>Hook: mutate({ appointmentId, newDate, newTime, petName, ownerId })
    Hook->>RPC: supabase.rpc("update_clinic_appointment", { date, time, status: scheduled })
    RPC-->>Hook: { success: true }
    Hook->>Hook: invalidateQueries (follow-ups, appointments, stats)
    Hook->>UI: toast.success
    Hook->>Push: send-push-notification type "appointment_rescheduled"
    Push->>Owner: FCM notification
```

---

## 7. Cancel Follow-Up — Sequence Diagram

```mermaid
sequenceDiagram
    participant Staff as Clinic Staff
    participant UI as EnhancedCancelDialog
    participant Hook as useCancelFollowUp
    participant RPC as update_clinic_appointment
    participant Push as send-push-notification
    participant Owner as Pet Owner

    Staff->>UI: Open cancel dialog
    Staff->>UI: Select reason, confirm
    UI->>Hook: mutate({ appointmentId, reason, source: clinic, petName, ownerId })
    Hook->>RPC: supabase.rpc("update_clinic_appointment", { status: cancelled, reason, source })
    RPC-->>Hook: { success: true }
    Hook->>Hook: invalidateQueries (follow-ups, appointments, stats)
    Hook->>UI: toast.success
    Hook->>Push: send-push-notification type "appointment_cancelled"
    Push->>Owner: FCM notification with cancellation reason
```

---

## 8. SLA Timer Processing — Sequence Diagram

```mermaid
sequenceDiagram
    participant Cron as Cron Trigger
    participant TimerFn as process-appointment-timers
    participant DB as Database RPCs
    participant Push as send-push-notification

    Cron->>TimerFn: Invoke (scheduled)
    TimerFn->>DB: get_requests_needing_clinic_reminder (1.5 min)
    DB-->>TimerFn: [{ request_id, clinic_id, pet_name, owner_name }]
    TimerFn->>DB: get_clinic_staff_ids(clinic_id)
    TimerFn->>Push: Notify each staff member
    TimerFn->>DB: mark_clinic_reminder_sent(request_id)

    TimerFn->>DB: get_requests_needing_admin_alert (3 min)
    DB-->>TimerFn: [{ request_id, clinic_id, pet_name, minutes_waiting }]
    TimerFn->>DB: get_clinic_admin_ids(clinic_id)
    TimerFn->>Push: Alert admins
    TimerFn->>DB: mark_admin_alert_sent(request_id)

    TimerFn->>DB: process_appointment_request_timers (10 min auto-cancel)
    TimerFn->>DB: get_auto_cancelled_requests_needing_notification
    DB-->>TimerFn: [{ request_id, owner_id, pet_name, clinic_name }]
    TimerFn->>Push: Notify owners of auto-cancellation
```

---

## 9. Appointment Status State Machine

```mermaid
stateDiagram-v2
    [*] --> scheduled : Created / Approved
    scheduled --> confirmed : Staff confirms
    confirmed --> completed : Staff marks complete
    confirmed --> cancelled : Staff cancels
    confirmed --> no_show : Staff marks no-show
    scheduled --> cancelled : Staff cancels
    scheduled --> no_show : Staff marks no-show
    cancelled --> [*] : Archive
    completed --> [*] : Archive
    no_show --> [*] : Archive
```

---

## 10. Request Status State Machine

```mermaid
stateDiagram-v2
    [*] --> pending : Client submits booking
    pending --> approved : Staff approves (with date/time)
    pending --> rejected : Staff rejects (with reason)
    pending --> auto_cancelled : SLA timer expires (10 min)
    approved --> [*]
    rejected --> [*]
    auto_cancelled --> [*]
```

---

## 11. Follow-Up Owner Confirmation State Machine

```mermaid
stateDiagram-v2
    [*] --> pending : Follow-up created by clinic
    pending --> confirmed : Owner accepts
    pending --> declined : Owner declines (with reason)
    confirmed --> cancelled : Clinic cancels
    declined --> cancelled : Clinic cancels
    pending --> cancelled : Clinic cancels
    cancelled --> rebooked : Clinic re-books (new record)
    rebooked --> pending : New follow-up created
```

---

## 12. Transition Matrices

### Appointment Request Transitions

| From | Action | To | Trigger Location | Client Impact |
|------|--------|----|------------------|--------------|
| pending | Staff approves | approved | RequestsList.tsx:81-98 | Push: appointment_approved |
| pending | Staff rejects | rejected | RequestsList.tsx:101-117 | Push: appointment_rejected |
| pending | 10min SLA expires | auto_cancelled | process-appointment-timers | Push: auto_cancelled |

### Appointment Status Transitions

| From | Action | To | Trigger Location | Notification |
|------|--------|----|------------------|-------------|
| scheduled | Staff confirms | confirmed | EnhancedAppointmentCard.tsx:194-203 | None |
| confirmed | Staff completes | completed | EnhancedAppointmentCard.tsx:207-215 | None |
| any active | Staff cancels | cancelled | EnhancedAppointmentCard.tsx:228-234 | None (regular) / Push (follow-up) |
| any active | Staff marks no-show | no-show | EnhancedAppointmentCard.tsx:225 | None |

### Follow-Up Confirmation Transitions

| From | Client Action | To | Clinic Sees | Clinic Actions |
|------|--------------|-----|-------------|----------------|
| pending | Owner accepts | confirmed | Green badge | Reschedule, Cancel |
| pending | Owner declines | declined | Red badge + reason | Reschedule, Cancel, Contact |
| any active | Clinic cancels | cancelled | Cancelled tab | Rebook, Archive |
| cancelled | Clinic rebooks | pending (new) | New follow-up | Reschedule, Cancel |

---

## 13. Module Dependency Graph

```mermaid
flowchart TD
    subgraph Pages
        AP[AppointmentsPage]
    end

    subgraph Components
        AL[AppointmentsList]
        RL[RequestsList]
        FUL[FollowUpsList]
        FUC[FollowUpCard]
        EAC[EnhancedAppointmentCard]
        AG[AppointmentGroup]
        AD[AppointmentDetails]
        EAF[EditAppointmentForm]
        BFD[BookFollowUpDialog]
        RFD[RescheduleFollowUpDialog]
        ECD[EnhancedCancelDialog]
        RBD[RebookFollowUpDialog]
    end

    subgraph Hooks
        UA[useAppointments]
        UAR[useAppointmentRequests]
        UFU[useFollowUps]
        UFUA[useFollowUpActions]
        UARCH[useArchive]
    end

    subgraph Backend
        RPC[Supabase RPCs]
        PUSH[send-push-notification]
        TIMER[process-appointment-timers]
    end

    AP --> AL
    AP --> AD
    AP --> EAF

    AL --> RL
    AL --> FUL
    AL --> AG
    AL --> UA
    AL --> UAR
    AL --> UFU
    AL --> UARCH

    RL --> UAR
    FUL --> UFU
    FUL --> FUC
    FUL --> RFD
    FUL --> ECD
    FUL --> RBD
    FUL --> UARCH

    AG --> EAC
    AD --> UA

    RFD --> UFUA
    ECD --> UFUA
    RBD --> UFUA
    BFD --> RPC

    UA --> RPC
    UAR --> RPC
    UFU --> RPC
    UFUA --> RPC
    UFUA --> PUSH
    UAR --> PUSH
    TIMER --> RPC
    TIMER --> PUSH
```
