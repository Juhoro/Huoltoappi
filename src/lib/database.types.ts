
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "app_setup": {
                  Row: {
                    "done_at": string,"id": number,"mode": string,"organization_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "done_at"?: string,"id": number,"mode": string,"organization_id"?: string | null
                  }
                  Update: {
                    "done_at"?: string,"id"?: number,"mode"?: string,"organization_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_setup_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_events": {
                  Row: {
                    "action": string,"actor": string | null,"created_at": string,"data": Json | null,"entity": string,"entity_id": string | null,"id": number,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor"?: string | null,"created_at"?: string,"data"?: Json | null,"entity": string,"entity_id"?: string | null,"id"?: never,"organization_id": string
                  }
                  Update: {
                    "action"?: string,"actor"?: string | null,"created_at"?: string,"data"?: Json | null,"entity"?: string,"entity_id"?: string | null,"id"?: never,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"background_tasks": {
                  Row: {
                    "attempts": number,"created_at": string,"created_by": string | null,"error": string | null,"finished_at": string | null,"id": string,"kind": string,"organization_id": string,"payload": NonNullable<Json>,"result": Json | null,"started_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"organization_id": string,"payload"?: NonNullable<Json>,"result"?: Json | null,"started_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"organization_id"?: string,"payload"?: NonNullable<Json>,"result"?: Json | null,"started_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "background_tasks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "background_tasks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "address": string | null,"city": string | null,"created_at": string,"email": string | null,"id": string,"lat": number | null,"lng": number | null,"name": string,"notes": string | null,"organization_id": string,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"city"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name": string,"notes"?: string | null,"organization_id": string,"phone"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"city"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string,"notes"?: string | null,"organization_id"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"document_templates": {
                  Row: {
                    "activated_at": string | null,"created_at": string,"created_by": string | null,"file_name": string | null,"id": string,"kind": string,"name": string,"organization_id": string,"size_bytes": number | null,"status": string,"storage_path": string,"tags": (string)[],"version": number,"warnings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"file_name"?: string | null,"id"?: string,"kind"?: string,"name": string,"organization_id": string,"size_bytes"?: number | null,"status"?: string,"storage_path": string,"tags"?: (string)[],"version"?: number,"warnings"?: NonNullable<Json>
                  }
                  Update: {
                    "activated_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"file_name"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"organization_id"?: string,"size_bytes"?: number | null,"status"?: string,"storage_path"?: string,"tags"?: (string)[],"version"?: number,"warnings"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_templates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "created_at": string,"created_by": string | null,"entity": string,"entity_id": string,"id": string,"organization_id": string,"revision": number,"sha256": string,"size_bytes": number,"storage_path": string,"template_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"entity": string,"entity_id": string,"id"?: string,"organization_id": string,"revision": number,"sha256": string,"size_bytes": number,"storage_path": string,"template_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"entity"?: string,"entity_id"?: string,"id"?: string,"organization_id"?: string,"revision"?: number,"sha256"?: string,"size_bytes"?: number,"storage_path"?: string,"template_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "document_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"feature_overrides": {
                  Row: {
                    "feature": string,"note": string | null,"organization_id": string,"updated_at": string,"updated_by": string | null,"valid_from": string,"valid_until": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "feature": string,"note"?: string | null,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string,"valid_until"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "feature"?: string,"note"?: string | null,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string,"valid_until"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "feature_overrides_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"geocode_cache": {
                  Row: {
                    "created_at": string,"display_name": string | null,"lat": number | null,"lng": number | null,"query": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"lat"?: number | null,"lng"?: number | null,"query": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"lat"?: number | null,"lng"?: number | null,"query"?: string
                  }
                  Relationships: [
                    
                  ]
                },"job_attachments": {
                  Row: {
                    "caption": string | null,"created_at": string,"created_by": string | null,"id": string,"job_id": string,"organization_id": string,"path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_id": string,"organization_id": string,"path": string
                  }
                  Update: {
                    "caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_id"?: string,"organization_id"?: string,"path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_attachments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_attachments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_attachments_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_extra_work": {
                  Row: {
                    "created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"description": string,"estimated_hours": number | null,"event_id": string | null,"id": string,"job_id": string,"organization_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"description": string,"estimated_hours"?: number | null,"event_id"?: string | null,"id"?: string,"job_id": string,"organization_id": string,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"description"?: string,"estimated_hours"?: number | null,"event_id"?: string | null,"id"?: string,"job_id"?: string,"organization_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_extra_work_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_extra_work_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_extra_work_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_extra_work_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_materials": {
                  Row: {
                    "created_at": string,"description": string,"id": string,"job_id": string,"missing": boolean,"organization_id": string,"product_id": string | null,"qty_needed": number,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"id"?: string,"job_id": string,"missing"?: boolean,"organization_id": string,"product_id"?: string | null,"qty_needed": number,"unit"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"id"?: string,"job_id"?: string,"missing"?: boolean,"organization_id"?: string,"product_id"?: string | null,"qty_needed"?: number,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_materials_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_materials_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "job_materials_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_reports": {
                  Row: {
                    "ai_used": boolean,"confirmed_at": string | null,"confirmed_by": string | null,"created_at": string,"created_by": string,"id": string,"job_id": string,"organization_id": string,"raw_text": string,"structured": Json | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_used"?: boolean,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"job_id": string,"organization_id": string,"raw_text"?: string,"structured"?: Json | null,"version": number
                  }
                  Update: {
                    "ai_used"?: boolean,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"job_id"?: string,"organization_id"?: string,"raw_text"?: string,"structured"?: Json | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_reports_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_reports_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_reports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_reports_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_status_events": {
                  Row: {
                    "actor": string | null,"created_at": string,"from_status": string | null,"id": number,"job_id": string,"note": string | null,"organization_id": string,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: never,"job_id": string,"note"?: string | null,"organization_id": string,"to_status": string
                  }
                  Update: {
                    "actor"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: never,"job_id"?: string,"note"?: string | null,"organization_id"?: string,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_status_events_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_status_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_status_events_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_visits": {
                  Row: {
                    "assigned_to": string | null,"created_at": string,"duration_minutes": number | null,"id": string,"job_id": string,"organization_id": string,"sort": number,"start_time": string | null,"status": string,"visit_date": string,"visit_duration": number | null
                  }
                  ComputedFields: "visit_duration"
                  Insert: {
                    "assigned_to"?: string | null,"created_at"?: string,"duration_minutes"?: number | null,"id"?: string,"job_id": string,"organization_id": string,"sort"?: number,"start_time"?: string | null,"status"?: string,"visit_date"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"created_at"?: string,"duration_minutes"?: number | null,"id"?: string,"job_id"?: string,"organization_id"?: string,"sort"?: number,"start_time"?: string | null,"status"?: string,"visit_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_visits_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_visits_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_visits_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "address": string | null,"billable_at": string | null,"city": string | null,"completed_at": string | null,"contact_name": string | null,"contact_phone": string | null,"create_event_id": string | null,"created_at": string,"created_by": string | null,"customer_id": string | null,"description": string,"estimated_hours": number | null,"id": string,"invoiced_at": string | null,"lat": number | null,"lng": number | null,"organization_id": string,"parent_job_id": string | null,"priority": string,"quote_id": string | null,"quote_revision": number | null,"site_id": string | null,"status": string,"title": string,"waiting_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"billable_at"?: string | null,"city"?: string | null,"completed_at"?: string | null,"contact_name"?: string | null,"contact_phone"?: string | null,"create_event_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"description"?: string,"estimated_hours"?: number | null,"id"?: string,"invoiced_at"?: string | null,"lat"?: number | null,"lng"?: number | null,"organization_id": string,"parent_job_id"?: string | null,"priority"?: string,"quote_id"?: string | null,"quote_revision"?: number | null,"site_id"?: string | null,"status"?: string,"title": string,"waiting_reason"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"billable_at"?: string | null,"city"?: string | null,"completed_at"?: string | null,"contact_name"?: string | null,"contact_phone"?: string | null,"create_event_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"description"?: string,"estimated_hours"?: number | null,"id"?: string,"invoiced_at"?: string | null,"lat"?: number | null,"lng"?: number | null,"organization_id"?: string,"parent_job_id"?: string | null,"priority"?: string,"quote_id"?: string | null,"quote_revision"?: number | null,"site_id"?: string | null,"status"?: string,"title"?: string,"waiting_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobs_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_organization_id_customer_id_fkey"
      columns: ["organization_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "jobs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "jobs_organization_id_site_id_fkey"
      columns: ["organization_id","site_id"]
isOneToOne: false
      referencedRelation: "sites"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "jobs_parent_fk"
      columns: ["organization_id","parent_job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"location_pings": {
                  Row: {
                    "accuracy": number | null,"id": number,"lat": number,"lng": number,"organization_id": string,"recorded_at": string,"shift_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy"?: number | null,"id"?: never,"lat": number,"lng": number,"organization_id": string,"recorded_at"?: string,"shift_id": string,"user_id": string
                  }
                  Update: {
                    "accuracy"?: number | null,"id"?: never,"lat"?: number,"lng"?: number,"organization_id"?: string,"recorded_at"?: string,"shift_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "location_pings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "location_pings_organization_id_shift_id_fkey"
      columns: ["organization_id","shift_id"]
isOneToOne: false
      referencedRelation: "shifts"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "location_pings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mail_connections": {
                  Row: {
                    "bcc_self": boolean,"connected_at": string,"connected_by": string | null,"dns_check": Json | null,"last_error": string | null,"last_error_code": string | null,"last_success_at": string | null,"last_test_at": string | null,"organization_id": string,"provider": string,"secret_id": string | null,"sender_email": string,"smtp_host": string | null,"smtp_port": number | null,"smtp_secure": boolean,"smtp_username": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bcc_self"?: boolean,"connected_at"?: string,"connected_by"?: string | null,"dns_check"?: Json | null,"last_error"?: string | null,"last_error_code"?: string | null,"last_success_at"?: string | null,"last_test_at"?: string | null,"organization_id": string,"provider": string,"secret_id"?: string | null,"sender_email": string,"smtp_host"?: string | null,"smtp_port"?: number | null,"smtp_secure"?: boolean,"smtp_username"?: string | null,"status"?: string
                  }
                  Update: {
                    "bcc_self"?: boolean,"connected_at"?: string,"connected_by"?: string | null,"dns_check"?: Json | null,"last_error"?: string | null,"last_error_code"?: string | null,"last_success_at"?: string | null,"last_test_at"?: string | null,"organization_id"?: string,"provider"?: string,"secret_id"?: string | null,"sender_email"?: string,"smtp_host"?: string | null,"smtp_port"?: number | null,"smtp_secure"?: boolean,"smtp_username"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mail_connections_connected_by_fkey"
      columns: ["connected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mail_connections_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"material_picks": {
                  Row: {
                    "created_at": string,"event_id": string,"id": string,"job_material_id": string,"organization_id": string,"picked_by": string | null,"qty": number,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"id"?: string,"job_material_id": string,"organization_id": string,"picked_by"?: string | null,"qty": number,"source"?: string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"id"?: string,"job_material_id"?: string,"organization_id"?: string,"picked_by"?: string | null,"qty"?: number,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "material_picks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "material_picks_organization_id_job_material_id_fkey"
      columns: ["organization_id","job_material_id"]
isOneToOne: false
      referencedRelation: "job_material_status"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_picks_organization_id_job_material_id_fkey"
      columns: ["organization_id","job_material_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_picks_picked_by_fkey"
      columns: ["picked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"material_scans": {
                  Row: {
                    "code": string,"created_at": string,"event_id": string,"id": string,"job_material_id": string | null,"normalized_code": string,"organization_id": string,"product_id": string | null,"qty": number | null,"result": string,"scanned_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"event_id": string,"id"?: string,"job_material_id"?: string | null,"normalized_code": string,"organization_id": string,"product_id"?: string | null,"qty"?: number | null,"result": string,"scanned_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"event_id"?: string,"id"?: string,"job_material_id"?: string | null,"normalized_code"?: string,"organization_id"?: string,"product_id"?: string | null,"qty"?: number | null,"result"?: string,"scanned_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "material_scans_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "material_scans_scanned_by_fkey"
      columns: ["scanned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"material_usage": {
                  Row: {
                    "created_at": string,"description": string,"id": string,"job_id": string,"job_material_id": string | null,"organization_id": string,"product_id": string | null,"qty": number,"recorded_by": string | null,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"id"?: string,"job_id": string,"job_material_id"?: string | null,"organization_id": string,"product_id"?: string | null,"qty": number,"recorded_by"?: string | null,"unit"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"id"?: string,"job_id"?: string,"job_material_id"?: string | null,"organization_id"?: string,"product_id"?: string | null,"qty"?: number,"recorded_by"?: string | null,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "material_usage_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "material_usage_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_usage_organization_id_job_material_id_fkey"
      columns: ["organization_id","job_material_id"]
isOneToOne: false
      referencedRelation: "job_material_status"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_usage_organization_id_job_material_id_fkey"
      columns: ["organization_id","job_material_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_usage_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "material_usage_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"module_entitlements": {
                  Row: {
                    "module": string,"note": string | null,"organization_id": string,"updated_at": string,"updated_by": string | null,"valid_from": string,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "module": string,"note"?: string | null,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string,"valid_until"?: string | null
                  }
                  Update: {
                    "module"?: string,"note"?: string | null,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "module_entitlements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_members": {
                  Row: {
                    "active": boolean,"created_at": string,"organization_id": string,"roles": (string)[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"organization_id": string,"roles"?: (string)[],"user_id": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"organization_id"?: string,"roles"?: (string)[],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organization_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "bic": string | null,"brand_color": string,"brand_version": number,"business_id": string | null,"created_at": string,"custom_domain": string | null,"default_vat_rate": number,"email": string | null,"font": string,"font_scale": number,"hourly_rate": number,"iban": string | null,"icon_path": string | null,"id": string,"labor_cost_rate": number,"logo_path": string | null,"mail_default_delivery": string,"mail_from_name": string | null,"mail_reply_to": string | null,"markup_pct": NonNullable<Json>,"name": string,"phone": string | null,"plan_key": string,"postal_city": string | null,"postal_code": string | null,"public_form_enabled": boolean,"quote_signer_name": string | null,"quote_signer_title": string | null,"quote_template": string,"quote_terms": string,"quote_validity_days": number,"report_footer": string | null,"slug": string,"street": string | null,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bic"?: string | null,"brand_color"?: string,"brand_version"?: number,"business_id"?: string | null,"created_at"?: string,"custom_domain"?: string | null,"default_vat_rate"?: number,"email"?: string | null,"font"?: string,"font_scale"?: number,"hourly_rate"?: number,"iban"?: string | null,"icon_path"?: string | null,"id"?: string,"labor_cost_rate"?: number,"logo_path"?: string | null,"mail_default_delivery"?: string,"mail_from_name"?: string | null,"mail_reply_to"?: string | null,"markup_pct"?: NonNullable<Json>,"name": string,"phone"?: string | null,"plan_key"?: string,"postal_city"?: string | null,"postal_code"?: string | null,"public_form_enabled"?: boolean,"quote_signer_name"?: string | null,"quote_signer_title"?: string | null,"quote_template"?: string,"quote_terms"?: string,"quote_validity_days"?: number,"report_footer"?: string | null,"slug": string,"street"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "bic"?: string | null,"brand_color"?: string,"brand_version"?: number,"business_id"?: string | null,"created_at"?: string,"custom_domain"?: string | null,"default_vat_rate"?: number,"email"?: string | null,"font"?: string,"font_scale"?: number,"hourly_rate"?: number,"iban"?: string | null,"icon_path"?: string | null,"id"?: string,"labor_cost_rate"?: number,"logo_path"?: string | null,"mail_default_delivery"?: string,"mail_from_name"?: string | null,"mail_reply_to"?: string | null,"markup_pct"?: NonNullable<Json>,"name"?: string,"phone"?: string | null,"plan_key"?: string,"postal_city"?: string | null,"postal_code"?: string | null,"public_form_enabled"?: boolean,"quote_signer_name"?: string | null,"quote_signer_title"?: string | null,"quote_template"?: string,"quote_terms"?: string,"quote_validity_days"?: number,"report_footer"?: string | null,"slug"?: string,"street"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "organizations_plan_key_fkey"
      columns: ["plan_key"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["key"]
    }
                  ]
                },"outbound_messages": {
                  Row: {
                    "attempts": number,"cc_emails": (string)[],"created_at": string,"delivery": string,"document_id": string | null,"entity": string,"entity_id": string,"error": string | null,"error_code": string | null,"finished_at": string | null,"id": string,"idempotency_key": string,"link_id": string | null,"organization_id": string,"provider": string,"provider_message_id": string | null,"revision": number,"sender_email": string | null,"sent_by": string | null,"started_at": string | null,"status": string,"subject": string | null,"to_emails": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"cc_emails"?: (string)[],"created_at"?: string,"delivery": string,"document_id"?: string | null,"entity": string,"entity_id": string,"error"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"idempotency_key": string,"link_id"?: string | null,"organization_id": string,"provider": string,"provider_message_id"?: string | null,"revision": number,"sender_email"?: string | null,"sent_by"?: string | null,"started_at"?: string | null,"status"?: string,"subject"?: string | null,"to_emails"?: (string)[]
                  }
                  Update: {
                    "attempts"?: number,"cc_emails"?: (string)[],"created_at"?: string,"delivery"?: string,"document_id"?: string | null,"entity"?: string,"entity_id"?: string,"error"?: string | null,"error_code"?: string | null,"finished_at"?: string | null,"id"?: string,"idempotency_key"?: string,"link_id"?: string | null,"organization_id"?: string,"provider"?: string,"provider_message_id"?: string | null,"revision"?: number,"sender_email"?: string | null,"sent_by"?: string | null,"started_at"?: string | null,"status"?: string,"subject"?: string | null,"to_emails"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "outbound_messages_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outbound_messages_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "quote_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outbound_messages_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outbound_messages_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "description": string,"features": NonNullable<Json>,"key": string,"name": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string,"features"?: NonNullable<Json>,"key": string,"name": string,"sort"?: number
                  }
                  Update: {
                    "description"?: string,"features"?: NonNullable<Json>,"key"?: string,"name"?: string,"sort"?: number
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_admins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"price_list_items": {
                  Row: {
                    "discount_pct": number,"ean": string | null,"id": number,"name": string,"organization_id": string,"price": number | null,"product_id": string | null,"sku": string,"unit": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "discount_pct"?: number,"ean"?: string | null,"id"?: never,"name": string,"organization_id": string,"price"?: number | null,"product_id"?: string | null,"sku": string,"unit"?: string,"version_id": string
                  }
                  Update: {
                    "discount_pct"?: number,"ean"?: string | null,"id"?: never,"name"?: string,"organization_id"?: string,"price"?: number | null,"product_id"?: string | null,"sku"?: string,"unit"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_list_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_list_items_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "price_list_items_organization_id_version_id_fkey"
      columns: ["organization_id","version_id"]
isOneToOne: false
      referencedRelation: "price_list_versions"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"price_list_versions": {
                  Row: {
                    "activated_at": string | null,"activated_by": string | null,"created_at": string,"created_by": string | null,"errors": NonNullable<Json>,"file_name": string | null,"file_path": string | null,"id": string,"matched_count": number,"organization_id": string,"price_list_id": string,"row_count": number,"status": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"errors"?: NonNullable<Json>,"file_name"?: string | null,"file_path"?: string | null,"id"?: string,"matched_count"?: number,"organization_id": string,"price_list_id": string,"row_count"?: number,"status"?: string,"version": number
                  }
                  Update: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"errors"?: NonNullable<Json>,"file_name"?: string | null,"file_path"?: string | null,"id"?: string,"matched_count"?: number,"organization_id"?: string,"price_list_id"?: string,"row_count"?: number,"status"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_list_versions_activated_by_fkey"
      columns: ["activated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_list_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_list_versions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_list_versions_organization_id_price_list_id_fkey"
      columns: ["organization_id","price_list_id"]
isOneToOne: false
      referencedRelation: "price_lists"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"price_lists": {
                  Row: {
                    "created_at": string,"created_by": string | null,"customer_id": string | null,"id": string,"kind": string,"name": string,"organization_id": string,"supplier": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"kind"?: string,"name": string,"organization_id": string,"supplier"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"organization_id"?: string,"supplier"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_lists_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_lists_organization_id_customer_id_fkey"
      columns: ["organization_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "price_lists_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"product_barcodes": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"id": string,"multiplier": number,"normalized_code": string,"organization_id": string,"product_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"multiplier"?: number,"normalized_code": string,"organization_id": string,"product_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"multiplier"?: number,"normalized_code"?: string,"organization_id"?: string,"product_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_barcodes_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_barcodes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_barcodes_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"products": {
                  Row: {
                    "active": boolean,"category": string,"cost": number | null,"created_at": string,"id": string,"name": string,"organization_id": string,"pack_size": number,"price": number,"sku": string | null,"sku_type": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category"?: string,"cost"?: number | null,"created_at"?: string,"id"?: string,"name": string,"organization_id": string,"pack_size"?: number,"price"?: number,"sku"?: string | null,"sku_type"?: string,"unit"?: string
                  }
                  Update: {
                    "active"?: boolean,"category"?: string,"cost"?: number | null,"created_at"?: string,"id"?: string,"name"?: string,"organization_id"?: string,"pack_size"?: number,"price"?: number,"sku"?: string | null,"sku_type"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar": string | null,"color": string,"created_at": string,"full_name": string,"id": string,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar"?: string | null,"color"?: string,"created_at"?: string,"full_name"?: string,"id": string,"phone"?: string | null
                  }
                  Update: {
                    "avatar"?: string | null,"color"?: string,"created_at"?: string,"full_name"?: string,"id"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"public_request_log": {
                  Row: {
                    "created_at": string,"id": number,"ip_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: never,"ip_hash": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: never,"ip_hash"?: string
                  }
                  Relationships: [
                    
                  ]
                },"quote_lines": {
                  Row: {
                    "description": string,"discount_pct": number,"id": string,"kind": string,"needs_review": boolean,"organization_id": string,"package_id": string | null,"price_list_version_id": string | null,"price_source": string | null,"product_id": string | null,"qty": number,"quote_id": string,"sort": number,"unit": string,"unit_cost": number | null,"unit_price": number,"vat_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "description": string,"discount_pct"?: number,"id"?: string,"kind"?: string,"needs_review"?: boolean,"organization_id": string,"package_id"?: string | null,"price_list_version_id"?: string | null,"price_source"?: string | null,"product_id"?: string | null,"qty"?: number,"quote_id": string,"sort"?: number,"unit"?: string,"unit_cost"?: number | null,"unit_price"?: number,"vat_rate"?: number
                  }
                  Update: {
                    "description"?: string,"discount_pct"?: number,"id"?: string,"kind"?: string,"needs_review"?: boolean,"organization_id"?: string,"package_id"?: string | null,"price_list_version_id"?: string | null,"price_source"?: string | null,"product_id"?: string | null,"qty"?: number,"quote_id"?: string,"sort"?: number,"unit"?: string,"unit_cost"?: number | null,"unit_price"?: number,"vat_rate"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_lines_organization_id_package_id_fkey"
      columns: ["organization_id","package_id"]
isOneToOne: false
      referencedRelation: "work_packages"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quote_lines_organization_id_price_list_version_id_fkey"
      columns: ["organization_id","price_list_version_id"]
isOneToOne: false
      referencedRelation: "price_list_versions"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quote_lines_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quote_lines_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"quote_id": string,"revision": number,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"quote_id": string,"revision": number,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"quote_id"?: string,"revision"?: number,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_links_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_links_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_page_views": {
                  Row: {
                    "id": number,"ip_hash": string | null,"link_id": string | null,"organization_id": string,"quote_id": string,"revision": number,"viewed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"ip_hash"?: string | null,"link_id"?: string | null,"organization_id": string,"quote_id": string,"revision": number,"viewed_at"?: string
                  }
                  Update: {
                    "id"?: never,"ip_hash"?: string | null,"link_id"?: string | null,"organization_id"?: string,"quote_id"?: string,"revision"?: number,"viewed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_page_views_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "quote_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_page_views_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_page_views_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_request_attachments": {
                  Row: {
                    "content_type": string | null,"created_at": string,"filename": string,"id": string,"organization_id": string,"path": string,"request_id": string,"size_bytes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "content_type"?: string | null,"created_at"?: string,"filename": string,"id"?: string,"organization_id": string,"path": string,"request_id": string,"size_bytes"?: number | null
                  }
                  Update: {
                    "content_type"?: string | null,"created_at"?: string,"filename"?: string,"id"?: string,"organization_id"?: string,"path"?: string,"request_id"?: string,"size_bytes"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_request_attachments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_request_attachments_organization_id_request_id_fkey"
      columns: ["organization_id","request_id"]
isOneToOne: false
      referencedRelation: "quote_requests"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_requests": {
                  Row: {
                    "address": string | null,"channel_id": string | null,"city": string | null,"contact_name": string,"created_at": string,"created_by": string | null,"customer_id": string | null,"description": string,"email": string | null,"external_id": string | null,"extra": NonNullable<Json>,"id": string,"organization_id": string,"phone": string | null,"site_id": string | null,"source": string,"status": string,"urgent": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"channel_id"?: string | null,"city"?: string | null,"contact_name": string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"description": string,"email"?: string | null,"external_id"?: string | null,"extra"?: NonNullable<Json>,"id"?: string,"organization_id": string,"phone"?: string | null,"site_id"?: string | null,"source"?: string,"status"?: string,"urgent"?: boolean
                  }
                  Update: {
                    "address"?: string | null,"channel_id"?: string | null,"city"?: string | null,"contact_name"?: string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"description"?: string,"email"?: string | null,"external_id"?: string | null,"extra"?: NonNullable<Json>,"id"?: string,"organization_id"?: string,"phone"?: string | null,"site_id"?: string | null,"source"?: string,"status"?: string,"urgent"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_requests_channel_id_fkey"
      columns: ["channel_id"]
isOneToOne: false
      referencedRelation: "request_channels"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_requests_organization_id_customer_id_fkey"
      columns: ["organization_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quote_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_requests_organization_id_site_id_fkey"
      columns: ["organization_id","site_id"]
isOneToOne: false
      referencedRelation: "sites"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_responses": {
                  Row: {
                    "decision": string,"document_id": string,"document_sha256": string,"id": string,"ip_hash": string | null,"link_id": string | null,"note": string | null,"organization_id": string,"quote_id": string,"responded_at": string,"responder_name": string,"revision": number,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "decision": string,"document_id": string,"document_sha256": string,"id"?: string,"ip_hash"?: string | null,"link_id"?: string | null,"note"?: string | null,"organization_id": string,"quote_id": string,"responded_at"?: string,"responder_name": string,"revision": number,"user_agent"?: string | null
                  }
                  Update: {
                    "decision"?: string,"document_id"?: string,"document_sha256"?: string,"id"?: string,"ip_hash"?: string | null,"link_id"?: string | null,"note"?: string | null,"organization_id"?: string,"quote_id"?: string,"responded_at"?: string,"responder_name"?: string,"revision"?: number,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_responses_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_responses_link_id_fkey"
      columns: ["link_id"]
isOneToOne: false
      referencedRelation: "quote_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_responses_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_responses_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"quote_revisions": {
                  Row: {
                    "created_at": string,"document_id": string | null,"id": string,"organization_id": string,"quote_id": string,"revision": number,"sent_by": string | null,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"document_id"?: string | null,"id"?: string,"organization_id": string,"quote_id": string,"revision": number,"sent_by"?: string | null,"snapshot": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"document_id"?: string | null,"id"?: string,"organization_id"?: string,"quote_id"?: string,"revision"?: number,"sent_by"?: string | null,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_revisions_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_revisions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_revisions_organization_id_quote_id_fkey"
      columns: ["organization_id","quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quote_revisions_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"quotes": {
                  Row: {
                    "accepted_at": string | null,"address": string | null,"city": string | null,"created_at": string,"created_by": string | null,"customer_id": string,"description": string,"estimated_hours": number,"id": string,"organization_id": string,"quote_request_id": string | null,"revision": number,"sent_at": string | null,"site_id": string | null,"status": string,"title": string,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"address"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id": string,"description"?: string,"estimated_hours"?: number,"id"?: string,"organization_id": string,"quote_request_id"?: string | null,"revision"?: number,"sent_at"?: string | null,"site_id"?: string | null,"status"?: string,"title": string,"valid_until"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"address"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string,"description"?: string,"estimated_hours"?: number,"id"?: string,"organization_id"?: string,"quote_request_id"?: string | null,"revision"?: number,"sent_at"?: string | null,"site_id"?: string | null,"status"?: string,"title"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotes_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_organization_id_customer_id_fkey"
      columns: ["organization_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quotes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_organization_id_quote_request_id_fkey"
      columns: ["organization_id","quote_request_id"]
isOneToOne: false
      referencedRelation: "quote_requests"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quotes_organization_id_site_id_fkey"
      columns: ["organization_id","site_id"]
isOneToOne: false
      referencedRelation: "sites"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"request_channels": {
                  Row: {
                    "created_at": string,"created_by": string | null,"email_tag": string | null,"enabled": boolean,"field_map": NonNullable<Json>,"id": string,"kind": string,"last_error": string | null,"last_fields": (string)[],"last_received_at": string | null,"name": string,"organization_id": string,"parse_with_ai": boolean,"received_count": number,"secret_id": string | null,"token_hash": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"email_tag"?: string | null,"enabled"?: boolean,"field_map"?: NonNullable<Json>,"id"?: string,"kind": string,"last_error"?: string | null,"last_fields"?: (string)[],"last_received_at"?: string | null,"name": string,"organization_id": string,"parse_with_ai"?: boolean,"received_count"?: number,"secret_id"?: string | null,"token_hash"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"email_tag"?: string | null,"enabled"?: boolean,"field_map"?: NonNullable<Json>,"id"?: string,"kind"?: string,"last_error"?: string | null,"last_fields"?: (string)[],"last_received_at"?: string | null,"name"?: string,"organization_id"?: string,"parse_with_ai"?: boolean,"received_count"?: number,"secret_id"?: string | null,"token_hash"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "request_channels_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "request_channels_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"shifts": {
                  Row: {
                    "auto_closed": boolean,"ended_at": string | null,"id": string,"organization_id": string,"started_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_closed"?: boolean,"ended_at"?: string | null,"id"?: string,"organization_id": string,"started_at"?: string,"user_id": string
                  }
                  Update: {
                    "auto_closed"?: boolean,"ended_at"?: string | null,"id"?: string,"organization_id"?: string,"started_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shifts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sites": {
                  Row: {
                    "address": string,"city": string | null,"created_at": string,"customer_id": string,"id": string,"lat": number | null,"lng": number | null,"name": string | null,"notes": string | null,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"city"?: string | null,"created_at"?: string,"customer_id": string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string | null,"notes"?: string | null,"organization_id": string
                  }
                  Update: {
                    "address"?: string,"city"?: string | null,"created_at"?: string,"customer_id"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string | null,"notes"?: string | null,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sites_organization_id_customer_id_fkey"
      columns: ["organization_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "sites_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entries": {
                  Row: {
                    "corrected_minutes": number | null,"correction_reason": string | null,"created_at": string,"ended_at": string | null,"event_id": string,"id": string,"job_id": string,"organization_id": string,"started_at": string,"user_id": string,"visit_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "corrected_minutes"?: number | null,"correction_reason"?: string | null,"created_at"?: string,"ended_at"?: string | null,"event_id": string,"id"?: string,"job_id": string,"organization_id": string,"started_at": string,"user_id": string,"visit_id"?: string | null
                  }
                  Update: {
                    "corrected_minutes"?: number | null,"correction_reason"?: string | null,"created_at"?: string,"ended_at"?: string | null,"event_id"?: string,"id"?: string,"job_id"?: string,"organization_id"?: string,"started_at"?: string,"user_id"?: string,"visit_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "time_entries_organization_id_visit_id_fkey"
      columns: ["organization_id","visit_id"]
isOneToOne: false
      referencedRelation: "job_visits"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "time_entries_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"upgrade_requests": {
                  Row: {
                    "created_at": string,"created_by": string | null,"feature": string,"handled_at": string | null,"id": string,"message": string | null,"organization_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"feature": string,"handled_at"?: string | null,"id"?: string,"message"?: string | null,"organization_id": string,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"feature"?: string,"handled_at"?: string | null,"id"?: string,"message"?: string | null,"organization_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "upgrade_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "upgrade_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"work_package_items": {
                  Row: {
                    "description": string,"id": string,"kind": string,"organization_id": string,"package_id": string,"product_id": string | null,"qty": number,"sort": number,"unit": string,"unit_price": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "description": string,"id"?: string,"kind"?: string,"organization_id": string,"package_id": string,"product_id"?: string | null,"qty": number,"sort"?: number,"unit"?: string,"unit_price"?: number | null
                  }
                  Update: {
                    "description"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"package_id"?: string,"product_id"?: string | null,"qty"?: number,"sort"?: number,"unit"?: string,"unit_price"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_package_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_package_items_organization_id_package_id_fkey"
      columns: ["organization_id","package_id"]
isOneToOne: false
      referencedRelation: "work_packages"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "work_package_items_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"work_packages": {
                  Row: {
                    "active": boolean,"created_at": string,"description": string,"id": string,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"description"?: string,"id"?: string,"name": string,"organization_id": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"description"?: string,"id"?: string,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_packages_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "job_material_status": {
                  Row: {
                    "description": string,"id": string,"job_id": string,"missing": boolean,"organization_id": string,"product_id": string | null,"qty_needed": number,"qty_picked": number | null,"qty_used": number | null,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                           "description"?: string | null,"id"?: string | null,"job_id"?: string | null,"missing"?: boolean | null,"organization_id"?: string | null,"product_id"?: string | null,"qty_needed"?: number | null,"qty_picked"?: never,"qty_used"?: never,"unit"?: string | null
                         }
                        Update: {
                           "description"?: string | null,"id"?: string | null,"job_id"?: string | null,"missing"?: boolean | null,"organization_id"?: string | null,"product_id"?: string | null,"qty_needed"?: number | null,"qty_picked"?: never,"qty_used"?: never,"unit"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "job_materials_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_materials_organization_id_job_id_fkey"
      columns: ["organization_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "job_materials_organization_id_product_id_fkey"
      columns: ["organization_id","product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"job_readiness": {
                  Row: {
                    "job_id": string,"lines": number | null,"lines_missing": number | null,"lines_ready": number | null,"readiness": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"job_time_totals": {
                  Row: {
                    "job_id": string,"minutes": number | null,"running": boolean | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"latest_locations": {
                  Row: {
                    "accuracy": number | null,"lat": number,"lng": number,"organization_id": string,"recorded_at": string,"shift_open": boolean | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "location_pings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "location_pings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "_audit":
{ Args: { "p_action": string,"p_data"?: Json,"p_entity": string,"p_id": string,"p_org": string }; Returns: undefined
                           },
"_branding_by_host":
{ Args: { "p_host": string }; Returns: {
              "brand_color": string,"font": string,"icon_path": string,"logo_path": string,"name": string
            }[]
                           },
"_can_see_entity":
{ Args: { "p_entity": string,"p_id": string,"p_org": string }; Returns: boolean
                           },
"_channel_active":
{ Args: { "p_channel": string }; Returns: boolean
                           },
"_channel_secret_get":
{ Args: { "p_channel": string }; Returns: string
                           },
"_channel_secret_set":
{ Args: { "p_channel": string,"p_secret": string }; Returns: undefined
                           },
"_claim_outbound":
{ Args: { "p_id": string }; Returns: boolean
                           },
"_ensure_site":
{ Args: { "p_address": string,"p_city": string,"p_customer": string,"p_lat"?: number,"p_lng"?: number,"p_org": string }; Returns: string
                           },
"_feature_value":
{ Args: { "p_feature": string,"p_org": string }; Returns: Json
                           },
"_issue_quote_link":
{ Args: { "p_quote_id": string,"p_revision": number,"p_user": string }; Returns: string
                           },
"_link_price_barcodes":
{ Args: { "p_version": string }; Returns: undefined
                           },
"_link_price_items":
{ Args: { "p_version": string }; Returns: number
                           },
"_mail_secret_delete":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_mail_secret_get":
{ Args: { "p_org": string }; Returns: string
                           },
"_mail_secret_set":
{ Args: { "p_org": string,"p_secret": string }; Returns: string
                           },
"_next_free_time":
{ Args: { "p_date": string,"p_user": string }; Returns: string
                           },
"_price_for":
{ Args: { "p_customer": string,"p_org": string,"p_product": string }; Returns: {
              "price_list_version_id": string,"price_source": string,"unit_cost": number,"unit_price": number
            }[]
                           },
"_quote_by_token":
{ Args: { "p_token": string }; Returns: {
              "current_revision": number,"document_id": string,"link_id": string,"organization_id": string,"quote_id": string,"response": Json,"revision": number,"snapshot": Json,"status": string,"valid_until": string
            }[]
                           },
"_quote_snapshot":
{ Args: { "p_quote_id": string }; Returns: Json
                           },
"_register_document":
{ Args: { "p_entity": string,"p_entity_id": string,"p_org": string,"p_path": string,"p_revision": number,"p_sha256": string,"p_size": number,"p_user": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"entity": string,
"entity_id": string,
"id": string,
"organization_id": string,
"revision": number,
"sha256": string,
"size_bytes": number,
"storage_path": string,
"template_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "documents"
        isOneToOne: true
        isSetofReturn: false
      } },
"_require_admin":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_require_billing":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_require_dispatch":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_require_job":
{ Args: { "p_job": string }; Returns: {
              "address": string | null,
"billable_at": string | null,
"city": string | null,
"completed_at": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"create_event_id": string | null,
"created_at": string,
"created_by": string | null,
"customer_id": string | null,
"description": string,
"estimated_hours": number | null,
"id": string,
"invoiced_at": string | null,
"lat": number | null,
"lng": number | null,
"organization_id": string,
"parent_job_id": string | null,
"priority": string,
"quote_id": string | null,
"quote_revision": number | null,
"site_id": string | null,
"status": string,
"title": string,
"waiting_reason": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "jobs"
        isOneToOne: true
        isSetofReturn: false
      } },
"_require_member":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_require_platform":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"_require_price_list":
{ Args: { "p_list": string }; Returns: undefined
                           },
"_require_quote":
{ Args: { "p_org": string }; Returns: undefined
                           },
"_set_document_template":
{ Args: { "p_document": string,"p_template": string }; Returns: undefined
                           },
"_set_job_status":
{ Args: { "p_job": Omit<Database["public"]['Tables']["jobs"]['Row'], Database["public"]['Tables']["jobs"]['ComputedFields']>,"p_note"?: string,"p_to": string }; Returns: undefined
                           },
"accept_quote":
{ Args: { "p_quote_id": string }; Returns: undefined
                           },
"activate_price_list_version":
{ Args: { "p_version_id": string }; Returns: undefined
                           },
"add_extra_work":
{ Args: { "p_description": string,"p_event_id": string,"p_hours"?: number,"p_job_id": string }; Returns: string
                           },
"approve_billing":
{ Args: { "p_job_id": string }; Returns: undefined
                           },
"assign_visit":
{ Args: { "p_date": string,"p_duration_minutes"?: number,"p_job_id": string,"p_start_time"?: string,"p_user_id": string,"p_visit_id"?: string }; Returns: string
                           },
"can_bill":
{ Args: { "p_org": string }; Returns: boolean
                           },
"can_bill_job":
{ Args: { "p_job": string }; Returns: boolean
                           },
"can_dispatch":
{ Args: { "p_org": string }; Returns: boolean
                           },
"can_price_list":
{ Args: { "p_list": string }; Returns: boolean
                           },
"can_quote":
{ Args: { "p_org": string }; Returns: boolean
                           },
"can_see_customer":
{ Args: { "p_customer": string }; Returns: boolean
                           },
"can_see_job":
{ Args: { "p_job": string }; Returns: boolean
                           },
"cancel_visit":
{ Args: { "p_visit_id": string }; Returns: undefined
                           },
"close_upgrade_request":
{ Args: { "p_id": string,"p_status": string }; Returns: undefined
                           },
"complete_job":
{ Args: { "p_job_id": string }; Returns: undefined
                           },
"correct_time":
{ Args: { "p_entry_id": string,"p_minutes": number,"p_reason": string }; Returns: undefined
                           },
"create_direct_job":
{ Args: { "p_address"?: string,"p_assigned_to"?: string,"p_city"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_customer_id"?: string,"p_customer_name"?: string,"p_description"?: string,"p_estimated_hours"?: number,"p_event_id": string,"p_lat"?: number,"p_lng"?: number,"p_materials"?: Json,"p_org": string,"p_priority"?: string,"p_title": string,"p_visit_date"?: string }; Returns: string
                           },
"create_job_from_quote":
{ Args: { "p_assigned_to"?: string,"p_quote_id": string,"p_visit_date"?: string }; Returns: string
                           },
"create_organization":
{ Args: { "p_modules"?: (string)[],"p_name": string,"p_slug": string }; Returns: string
                           },
"create_products_from_price_list":
{ Args: { "p_category"?: string,"p_version_id": string }; Returns: number
                           },
"customer_respond_quote":
{ Args: { "p_decision": string,"p_ip_hash": string,"p_name": string,"p_note": string,"p_token": string,"p_user_agent": string }; Returns: Json
                           },
"decide_extra_work":
{ Args: { "p_approve": boolean,"p_id": string }; Returns: undefined
                           },
"end_shift":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"feature_limit":
{ Args: { "p_feature": string,"p_org": string }; Returns: number
                           },
"has_feature":
{ Args: { "p_feature": string,"p_org": string }; Returns: boolean
                           },
"has_module":
{ Args: { "p_module": string,"p_org": string }; Returns: boolean
                           },
"has_role":
{ Args: { "p_org": string,"p_role": string }; Returns: boolean
                           },
"is_admin":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_field":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_member":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_office":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"link_barcode":
{ Args: { "p_code": string,"p_multiplier"?: number,"p_org": string,"p_product_id": string }; Returns: undefined
                           },
"link_follow_up":
{ Args: { "p_job_id": string,"p_parent_id": string }; Returns: undefined
                           },
"log_scan":
{ Args: { "p_code": string,"p_event_id": string,"p_org": string,"p_result": string }; Returns: undefined
                           },
"mail_status":
{ Args: { "p_org": string }; Returns: {
              "last_error": string,"last_success_at": string,"provider": string,"sender_email": string,"status": string
            }[]
                           },
"maintenance_cleanup":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"mark_invoiced":
{ Args: { "p_job_ids": (string)[] }; Returns: number
                           },
"my_features":
{ Args: { "p_org": string }; Returns: Json
                           },
"normalize_barcode":
{ Args: { "p_code": string }; Returns: string
                           },
"plan_job":
{ Args: { "p_date": string,"p_job_id": string,"p_user_id": string }; Returns: string
                           },
"price_for":
{ Args: { "p_customer"?: string,"p_org": string,"p_product": string }; Returns: {
              "price_list_version_id": string,"price_source": string,"unit_cost": number,"unit_price": number
            }[]
                           },
"quote_add_line":
{ Args: { "p_description"?: string,"p_kind": string,"p_needs_review"?: boolean,"p_package_id"?: string,"p_product_id"?: string,"p_qty"?: number,"p_quote_id": string,"p_unit"?: string,"p_unit_price"?: number }; Returns: string
                           },
"quote_add_package":
{ Args: { "p_multiplier"?: number,"p_package_id": string,"p_quote_id": string }; Returns: number
                           },
"record_extra_pick":
{ Args: { "p_event_id": string,"p_job_id": string,"p_product_id": string,"p_qty": number,"p_source"?: string }; Returns: Json
                           },
"record_pick":
{ Args: { "p_code"?: string,"p_event_id": string,"p_job_material_id": string,"p_qty": number,"p_source"?: string }; Returns: Json
                           },
"reject_quote":
{ Args: { "p_quote_id": string }; Returns: undefined
                           },
"reopen_job":
{ Args: { "p_job_id": string,"p_reason": string }; Returns: undefined
                           },
"reopen_own_job":
{ Args: { "p_job_id": string }; Returns: undefined
                           },
"request_upgrade":
{ Args: { "p_feature": string,"p_message"?: string,"p_org": string }; Returns: string
                           },
"revise_quote":
{ Args: { "p_quote_id": string }; Returns: number
                           },
"save_plan":
{ Args: { "p_description": string,"p_features": Json,"p_key": string,"p_name": string,"p_sort"?: number }; Returns: undefined
                           },
"save_report":
{ Args: { "p_ai_used"?: boolean,"p_confirm"?: boolean,"p_job_id": string,"p_raw_text": string,"p_structured"?: Json }; Returns: string
                           },
"save_usage":
{ Args: { "p_items": Json,"p_job_id": string }; Returns: undefined
                           },
"send_quote":
{ Args: { "p_quote_id": string }; Returns: number
                           },
"set_attachment_caption":
{ Args: { "p_caption": string,"p_id": string }; Returns: undefined
                           },
"set_avatar":
{ Args: { "p_avatar": string,"p_user": string }; Returns: undefined
                           },
"set_entitlement":
{ Args: { "p_enabled": boolean,"p_module": string,"p_note"?: string,"p_org": string,"p_valid_until"?: string }; Returns: undefined
                           },
"set_feature_override":
{ Args: { "p_feature": string,"p_note"?: string,"p_org": string,"p_valid_until"?: string,"p_value": Json }; Returns: undefined
                           },
"set_job_waiting":
{ Args: { "p_job_id": string,"p_reason": string }; Returns: undefined
                           },
"set_material_missing":
{ Args: { "p_job_material_id": string,"p_missing": boolean }; Returns: undefined
                           },
"set_plan":
{ Args: { "p_org": string,"p_plan": string }; Returns: undefined
                           },
"set_visit_time":
{ Args: { "p_duration_minutes"?: number,"p_start_time": string,"p_visit_id": string }; Returns: undefined
                           },
"shares_org":
{ Args: { "p_user": string }; Returns: boolean
                           },
"start_price_list_import":
{ Args: { "p_file_name": string,"p_file_path": string,"p_price_list_id": string }; Returns: Json
                           },
"start_shift":
{ Args: { "p_org": string }; Returns: string
                           },
"start_work":
{ Args: { "p_event_id": string,"p_job_id": string,"p_started_at"?: string,"p_visit_id"?: string }; Returns: string
                           },
"stop_work":
{ Args: { "p_corrected_minutes"?: number,"p_ended_at"?: string,"p_reason"?: string,"p_start_event_id": string }; Returns: undefined
                           },
"visit_duration":
{ Args: { "p_visit": Omit<Database["public"]['Tables']["job_visits"]['Row'], Database["public"]['Tables']["job_visits"]['ComputedFields']> }; Returns: number
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
