# WORK LINK INTERNATIONAL PVT. LTD. — Employee Collection & Document Management Portal

Full-stack internal recruitment operations portal built entirely with **React + TypeScript**, **Node.js + Express**, and **Node.js Internal SQLite SQL Database (`node:sqlite`)** with zero external database dependencies.

## Features & Security Architecture

- **Internal SQL Database (`node:sqlite`)**: Stores `employees`, `clients`, `payments`, `adjustments`, `documents`, `document_blobs`, `password_reset_tokens`, and `audit_logs` in a `STRICT` relational SQLite database (`.data/worklink.db` by default, configurable via `DATABASE_PATH`) with WAL mode, foreign keys, and atomic SQL transactions.
- **Role Isolation (`admin` & `employee`)**: No public sign-up. Administrator provisions employee accounts (`Employee ID` and `Employee Name`) and manages access status.
- **Employee-Wise Collection Ownership**: Every client record belongs to one employee (`employee_uid`, `employee_id`). Employees can list, view, edit, pay, and upload only for their own clients; Admins can access and filter across all employees.
- **Integer Paisa Financial Integrity**: All NPR amounts are stored as integer paisa (`INTEGER`, 100 paisa = 1 NPR). Paid and pending balances are calculated server-side from confirmed payments minus admin-approved refunds/adjustments. Every payment requires a **Reference Code** and is append-only for employees.
- **Private SQL Document Vault**: 5 dedicated document slots (`Passport Info Page`, `Citizenship Front`, `Citizenship Back`, `Passport-size Photo`, `Other Documents`). Uploads validate file magic bytes (`JPEG`, `PNG`, `WebP`, `PDF`) server-side, store binary files inside the private `document_blobs` SQL table, and stream previews/downloads strictly through authenticated, ownership-verified endpoints with `Cache-Control: private, no-store`.
- **Reports, CSV/PDF Exports & Audit Logs**: Employee-wise, date-wise, payment reference, and incomplete-document reports with role-scoped formula-safe CSV exports, printable PDF reports, and an append-only audit trail.

## Running & Deployment

```bash
npm install
npm run dev
```

### First-Run Administrator Provisioning
1. Open the application URL.
2. When no administrator exists yet, the **First-Run Administrator Setup** form appears automatically.
3. Create the primary Administrator account, then sign in and provision Employee accounts under **Employees**.

## Verification & Testing

```bash
npm run lint
npm run build
npm test
```

## Backups & Retention
- Back up `.data/worklink.db` (along with `-wal` / `-shm` or using SQLite online backup) on a regular schedule.
- Never delete employee accounts with existing client records; deactivate access instead to preserve audit and financial history.
