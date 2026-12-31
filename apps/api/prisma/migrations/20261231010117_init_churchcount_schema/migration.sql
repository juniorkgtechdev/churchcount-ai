-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "CameraProtocol" AS ENUM ('RTSP', 'RTSPS', 'ONVIF', 'HTTP_MJPEG');

-- CreateEnum
CREATE TYPE "CameraStatus" AS ENUM ('ONLINE', 'OFFLINE', 'DEGRADED', 'MAINTENANCE', 'DISABLED');

-- CreateEnum
CREATE TYPE "ServiceSessionStatus" AS ENUM ('SCHEDULED', 'AWAITING_OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CountCategory" AS ENUM ('ADULT', 'CHILD', 'STAFF', 'MUSICIAN');

-- CreateEnum
CREATE TYPE "DetectionDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "ClassificationSource" AS ENUM ('ANONYMOUS_AI', 'BIOMETRIC_AND_SCHEDULE', 'MANUAL_CHECKIN_AND_SCHEDULE', 'REGISTERED_UNSCHEDULED_AS_VISITOR', 'MANUAL_CORRECTION');

-- CreateEnum
CREATE TYPE "PersonType" AS ENUM ('STAFF', 'MUSICIAN');

-- CreateEnum
CREATE TYPE "TeamAttendanceStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'DECLINED', 'VALIDATED_BY_AI', 'ABSENT', 'SUBSTITUTED');

-- CreateEnum
CREATE TYPE "ScheduleAssignmentStatus" AS ENUM ('INVITED', 'CONFIRMED', 'DECLINED', 'SUBSTITUTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ON_LEAVE');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('GRANTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LegalBasis" AS ENUM ('CONSENT', 'LEGITIMATE_INTEREST', 'CONTRACT_EXECUTION', 'LEGAL_OBLIGATION');

-- CreateEnum
CREATE TYPE "EquipmentType" AS ENUM ('CAMERA', 'NVR', 'DVR', 'SERVER', 'NETWORK_SWITCH', 'ROUTER', 'UPS', 'OTHER');

-- CreateEnum
CREATE TYPE "MaintenanceType" AS ENUM ('PREVENTIVE', 'CORRECTIVE', 'CALIBRATION', 'FIRMWARE_UPDATE', 'INSPECTION');

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "churches" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "document" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "estimated_members" INTEGER NOT NULL DEFAULT 3000,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT NOT NULL DEFAULT 'BR',
    "reid_match_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.78,
    "bio_match_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.82,
    "temp_data_retention_hours" INTEGER NOT NULL DEFAULT 24,
    "biometric_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "churches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "church_id" TEXT,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "church_id" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "church_id" TEXT,
    "user_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "metadata" JSONB,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entrances" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entrances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cameras" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "entrance_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 554,
    "protocol" "CameraProtocol" NOT NULL DEFAULT 'RTSP',
    "rtsp_url_encrypted" TEXT NOT NULL,
    "status" "CameraStatus" NOT NULL DEFAULT 'OFFLINE',
    "resolution" TEXT,
    "fps" INTEGER DEFAULT 15,
    "last_connection_at" TIMESTAMP(3),
    "detection_zones" JSONB,
    "virtual_lines" JSONB,
    "child_height_ratio" DOUBLE PRECISION NOT NULL DEFAULT 0.68,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_health_logs" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "camera_id" TEXT NOT NULL,
    "status" "CameraStatus" NOT NULL,
    "latency_ms" INTEGER,
    "measured_fps" DOUBLE PRECISION,
    "error_message" TEXT,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "camera_health_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_special" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_schedules" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "count_open_before_min" INTEGER NOT NULL DEFAULT 45,
    "count_close_after_min" INTEGER NOT NULL DEFAULT 30,
    "is_recurring" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_sessions" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "schedule_id" TEXT,
    "title" TEXT NOT NULL,
    "service_date" DATE NOT NULL,
    "scheduled_start_at" TIMESTAMP(3) NOT NULL,
    "scheduled_end_at" TIMESTAMP(3) NOT NULL,
    "count_window_start_at" TIMESTAMP(3) NOT NULL,
    "count_window_end_at" TIMESTAMP(3) NOT NULL,
    "actual_opened_at" TIMESTAMP(3),
    "actual_closed_at" TIMESTAMP(3),
    "status" "ServiceSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "manual_override" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "total_count" INTEGER NOT NULL DEFAULT 0,
    "adult_count" INTEGER NOT NULL DEFAULT 0,
    "child_count" INTEGER NOT NULL DEFAULT 0,
    "staff_count" INTEGER NOT NULL DEFAULT 0,
    "musician_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_session_entrances" (
    "service_session_id" TEXT NOT NULL,
    "entrance_id" TEXT NOT NULL,

    CONSTRAINT "service_session_entrances_pkey" PRIMARY KEY ("service_session_id","entrance_id")
);

-- CreateTable
CREATE TABLE "service_session_cameras" (
    "service_session_id" TEXT NOT NULL,
    "camera_id" TEXT NOT NULL,

    CONSTRAINT "service_session_cameras_pkey" PRIMARY KEY ("service_session_id","camera_id")
);

-- CreateTable
CREATE TABLE "detections" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_session_id" TEXT NOT NULL,
    "entrance_id" TEXT NOT NULL,
    "camera_id" TEXT NOT NULL,
    "external_event_id" TEXT NOT NULL,
    "tracker_id" TEXT NOT NULL,
    "reid_cluster_id" TEXT NOT NULL,
    "direction" "DetectionDirection" NOT NULL,
    "visual_category_hint" "CountCategory" NOT NULL,
    "visual_confidence" DOUBLE PRECISION NOT NULL,
    "matched_person_type" "PersonType",
    "matched_person_id" TEXT,
    "match_confidence" DOUBLE PRECISION,
    "deduplicated" BOOLEAN NOT NULL DEFAULT false,
    "detected_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "detections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "count_events" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_session_id" TEXT NOT NULL,
    "entrance_id" TEXT NOT NULL,
    "camera_id" TEXT,
    "passage_identity_key" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "category" "CountCategory" NOT NULL,
    "classification_source" "ClassificationSource" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "staff_member_id" TEXT,
    "musician_id" TEXT,
    "counted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "count_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_members" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "user_id" TEXT,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "department" TEXT NOT NULL,
    "role_title" TEXT NOT NULL,
    "team_name" TEXT,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "biometric_authorized" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_schedules" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_session_id" TEXT NOT NULL,
    "staff_member_id" TEXT NOT NULL,
    "assigned_role" TEXT,
    "status" "ScheduleAssignmentStatus" NOT NULL DEFAULT 'INVITED',
    "confirmed_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instruments" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "category" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instruments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "musicians" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "user_id" TEXT,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "worship_team" TEXT,
    "availability_notes" TEXT,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "biometric_authorized" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "musicians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "musician_instruments" (
    "id" TEXT NOT NULL,
    "musician_id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "musician_instruments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "musician_schedules" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_session_id" TEXT NOT NULL,
    "musician_id" TEXT NOT NULL,
    "instrument_id" TEXT,
    "is_worship_leader" BOOLEAN NOT NULL DEFAULT false,
    "status" "ScheduleAssignmentStatus" NOT NULL DEFAULT 'INVITED',
    "confirmed_at" TIMESTAMP(3),
    "declined_reason" TEXT,
    "substituted_by_id" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "musician_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_attendance" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "service_session_id" TEXT NOT NULL,
    "person_type" "PersonType" NOT NULL,
    "person_id" TEXT NOT NULL,
    "status" "TeamAttendanceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "checked_in_at" TIMESTAMP(3),
    "validated_by" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "privacy_consents" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_type" "PersonType" NOT NULL,
    "person_id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "legal_basis" "LegalBasis" NOT NULL,
    "status" "ConsentStatus" NOT NULL DEFAULT 'GRANTED',
    "version" TEXT NOT NULL DEFAULT '1.0',
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "evidence_ref" TEXT,

    CONSTRAINT "privacy_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biometric_templates" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_type" "PersonType" NOT NULL,
    "person_id" TEXT NOT NULL,
    "consent_id" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "encrypted_template" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biometric_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_photos" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "person_type" "PersonType" NOT NULL,
    "person_id" TEXT NOT NULL,
    "consent_id" TEXT,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_records" (
    "id" TEXT NOT NULL,
    "church_id" TEXT NOT NULL,
    "camera_id" TEXT,
    "equipment_type" "EquipmentType" NOT NULL,
    "equipment_name" TEXT NOT NULL,
    "maintenance_type" "MaintenanceType" NOT NULL,
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'OPEN',
    "technician_user_id" TEXT,
    "issue_description" TEXT NOT NULL,
    "service_description" TEXT,
    "performed_at" TIMESTAMP(3),
    "next_preventive_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "churches_slug_key" ON "churches"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_church_id_status_idx" ON "users"("church_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "roles_church_id_code_key" ON "roles"("church_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refresh_token_hash_key" ON "user_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_church_id_created_at_idx" ON "audit_logs"("church_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "entrances_church_id_code_key" ON "entrances"("church_id", "code");

-- CreateIndex
CREATE INDEX "cameras_church_id_status_idx" ON "cameras"("church_id", "status");

-- CreateIndex
CREATE INDEX "cameras_entrance_id_idx" ON "cameras"("entrance_id");

-- CreateIndex
CREATE INDEX "camera_health_logs_camera_id_recorded_at_idx" ON "camera_health_logs"("camera_id", "recorded_at");

-- CreateIndex
CREATE INDEX "camera_health_logs_church_id_recorded_at_idx" ON "camera_health_logs"("church_id", "recorded_at");

-- CreateIndex
CREATE INDEX "services_church_id_is_active_idx" ON "services"("church_id", "is_active");

-- CreateIndex
CREATE INDEX "service_schedules_church_id_day_of_week_is_active_idx" ON "service_schedules"("church_id", "day_of_week", "is_active");

-- CreateIndex
CREATE INDEX "service_sessions_church_id_service_date_idx" ON "service_sessions"("church_id", "service_date");

-- CreateIndex
CREATE INDEX "service_sessions_church_id_status_idx" ON "service_sessions"("church_id", "status");

-- CreateIndex
CREATE INDEX "service_sessions_status_count_window_start_at_count_window__idx" ON "service_sessions"("status", "count_window_start_at", "count_window_end_at");

-- CreateIndex
CREATE INDEX "detections_service_session_id_detected_at_idx" ON "detections"("service_session_id", "detected_at");

-- CreateIndex
CREATE INDEX "detections_service_session_id_reid_cluster_id_idx" ON "detections"("service_session_id", "reid_cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "detections_church_id_external_event_id_key" ON "detections"("church_id", "external_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "count_events_idempotency_key_key" ON "count_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "count_events_church_id_service_session_id_category_idx" ON "count_events"("church_id", "service_session_id", "category");

-- CreateIndex
CREATE INDEX "count_events_church_id_counted_at_idx" ON "count_events"("church_id", "counted_at");

-- CreateIndex
CREATE UNIQUE INDEX "count_events_service_session_id_passage_identity_key_key" ON "count_events"("service_session_id", "passage_identity_key");

-- CreateIndex
CREATE UNIQUE INDEX "staff_members_user_id_key" ON "staff_members"("user_id");

-- CreateIndex
CREATE INDEX "staff_members_church_id_status_idx" ON "staff_members"("church_id", "status");

-- CreateIndex
CREATE INDEX "staff_schedules_church_id_service_session_id_status_idx" ON "staff_schedules"("church_id", "service_session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "staff_schedules_service_session_id_staff_member_id_key" ON "staff_schedules"("service_session_id", "staff_member_id");

-- CreateIndex
CREATE UNIQUE INDEX "instruments_church_id_code_key" ON "instruments"("church_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "musicians_user_id_key" ON "musicians"("user_id");

-- CreateIndex
CREATE INDEX "musicians_church_id_status_idx" ON "musicians"("church_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "musician_instruments_musician_id_instrument_id_key" ON "musician_instruments"("musician_id", "instrument_id");

-- CreateIndex
CREATE INDEX "musician_schedules_church_id_service_session_id_status_idx" ON "musician_schedules"("church_id", "service_session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "musician_schedules_service_session_id_musician_id_key" ON "musician_schedules"("service_session_id", "musician_id");

-- CreateIndex
CREATE INDEX "team_attendance_church_id_service_session_id_person_type_idx" ON "team_attendance"("church_id", "service_session_id", "person_type");

-- CreateIndex
CREATE UNIQUE INDEX "team_attendance_service_session_id_person_type_person_id_key" ON "team_attendance"("service_session_id", "person_type", "person_id");

-- CreateIndex
CREATE INDEX "privacy_consents_church_id_person_type_person_id_status_idx" ON "privacy_consents"("church_id", "person_type", "person_id", "status");

-- CreateIndex
CREATE INDEX "biometric_templates_church_id_person_type_person_id_is_acti_idx" ON "biometric_templates"("church_id", "person_type", "person_id", "is_active");

-- CreateIndex
CREATE INDEX "person_photos_church_id_person_type_person_id_idx" ON "person_photos"("church_id", "person_type", "person_id");

-- CreateIndex
CREATE INDEX "maintenance_records_church_id_status_idx" ON "maintenance_records"("church_id", "status");

-- CreateIndex
CREATE INDEX "maintenance_records_church_id_next_preventive_at_idx" ON "maintenance_records"("church_id", "next_preventive_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entrances" ADD CONSTRAINT "entrances_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_entrance_id_fkey" FOREIGN KEY ("entrance_id") REFERENCES "entrances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_health_logs" ADD CONSTRAINT "camera_health_logs_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_health_logs" ADD CONSTRAINT "camera_health_logs_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_schedules" ADD CONSTRAINT "service_schedules_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_schedules" ADD CONSTRAINT "service_schedules_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "service_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_session_entrances" ADD CONSTRAINT "service_session_entrances_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_session_entrances" ADD CONSTRAINT "service_session_entrances_entrance_id_fkey" FOREIGN KEY ("entrance_id") REFERENCES "entrances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_session_cameras" ADD CONSTRAINT "service_session_cameras_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_session_cameras" ADD CONSTRAINT "service_session_cameras_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detections" ADD CONSTRAINT "detections_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detections" ADD CONSTRAINT "detections_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detections" ADD CONSTRAINT "detections_entrance_id_fkey" FOREIGN KEY ("entrance_id") REFERENCES "entrances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detections" ADD CONSTRAINT "detections_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_entrance_id_fkey" FOREIGN KEY ("entrance_id") REFERENCES "entrances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_staff_member_id_fkey" FOREIGN KEY ("staff_member_id") REFERENCES "staff_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "count_events" ADD CONSTRAINT "count_events_musician_id_fkey" FOREIGN KEY ("musician_id") REFERENCES "musicians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_schedules" ADD CONSTRAINT "staff_schedules_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_schedules" ADD CONSTRAINT "staff_schedules_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_schedules" ADD CONSTRAINT "staff_schedules_staff_member_id_fkey" FOREIGN KEY ("staff_member_id") REFERENCES "staff_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musicians" ADD CONSTRAINT "musicians_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musicians" ADD CONSTRAINT "musicians_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_instruments" ADD CONSTRAINT "musician_instruments_musician_id_fkey" FOREIGN KEY ("musician_id") REFERENCES "musicians"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_instruments" ADD CONSTRAINT "musician_instruments_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_schedules" ADD CONSTRAINT "musician_schedules_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_schedules" ADD CONSTRAINT "musician_schedules_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_schedules" ADD CONSTRAINT "musician_schedules_musician_id_fkey" FOREIGN KEY ("musician_id") REFERENCES "musicians"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "musician_schedules" ADD CONSTRAINT "musician_schedules_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_attendance" ADD CONSTRAINT "team_attendance_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_attendance" ADD CONSTRAINT "team_attendance_service_session_id_fkey" FOREIGN KEY ("service_session_id") REFERENCES "service_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_consents" ADD CONSTRAINT "privacy_consents_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_templates" ADD CONSTRAINT "biometric_templates_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_templates" ADD CONSTRAINT "biometric_templates_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "privacy_consents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_photos" ADD CONSTRAINT "person_photos_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_photos" ADD CONSTRAINT "person_photos_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "privacy_consents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_church_id_fkey" FOREIGN KEY ("church_id") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_technician_user_id_fkey" FOREIGN KEY ("technician_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
