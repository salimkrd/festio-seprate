export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string
          actor_email: string
          actor_id: string
          actor_role: string
          details: NonNullable<Json>
          id: string
          target_collection: string
          target_doc_id: string
          timestamp: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string
          actor_id?: string
          actor_role?: string
          details?: NonNullable<Json>
          id: string
          target_collection?: string
          target_doc_id?: string
          timestamp?: string
        }
        Update: {
          action?: string
          actor_email?: string
          actor_id?: string
          actor_role?: string
          details?: NonNullable<Json>
          id?: string
          target_collection?: string
          target_doc_id?: string
          timestamp?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          age_range: string
          chest_number_mode: string | null
          chest_number_start: number | null
          class_range: string
          code: string
          created_at: string
          eligibility: string
          eligible_category_ids: Json
          id: string
          name: string
          participant_eligibility: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          age_range?: string
          chest_number_mode?: string | null
          chest_number_start?: number | null
          class_range?: string
          code: string
          created_at?: string
          eligibility?: string
          eligible_category_ids?: Json
          id: string
          name: string
          participant_eligibility?: string
          status?: string
          updated_at?: string
        }
        Update: {
          age_range?: string
          chest_number_mode?: string | null
          chest_number_start?: number | null
          class_range?: string
          code?: string
          created_at?: string
          eligibility?: string
          eligible_category_ids?: Json
          id?: string
          name?: string
          participant_eligibility?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      competition_marking_locks: {
        Row: {
          competition_id: string
          finalized: boolean
          locked: boolean
          locked_at: string | null
          locked_by: string | null
          marking_started: boolean
          reassignment_in_progress: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          competition_id: string
          finalized?: boolean
          locked?: boolean
          locked_at?: string | null
          locked_by?: string | null
          marking_started?: boolean
          reassignment_in_progress?: boolean
          updated_at?: string
        }
        Update: {
          competition_id?: string
          finalized?: boolean
          locked?: boolean
          locked_at?: string | null
          locked_by?: string | null
          marking_started?: boolean
          reassignment_in_progress?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_marking_locks_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: true
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          assigned_judges: NonNullable<Json>
          category_id: string
          category_name: string
          code: string
          configured_duration_minutes: number | null
          created_at: string
          criteria: NonNullable<Json>
          date: string
          duration_minutes: number
          group_size: number | null
          id: string
          max_entries_per_team: number
          name: string
          performance_mode: string | null
          schedule_completed_at: string | null
          schedule_completed_by: string | null
          schedule_started_at: string | null
          schedule_status: string
          stage_id: string | null
          stage_name: string
          status: string
          time_slot: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_judges?: NonNullable<Json>
          category_id: string
          category_name?: string
          code: string
          configured_duration_minutes?: number | null
          created_at?: string
          criteria?: NonNullable<Json>
          date?: string
          duration_minutes?: number
          group_size?: number | null
          id: string
          max_entries_per_team?: number
          name: string
          performance_mode?: string | null
          schedule_completed_at?: string | null
          schedule_completed_by?: string | null
          schedule_started_at?: string | null
          schedule_status?: string
          stage_id?: string | null
          stage_name?: string
          status?: string
          time_slot?: string
          type: string
          updated_at?: string
        }
        Update: {
          assigned_judges?: NonNullable<Json>
          category_id?: string
          category_name?: string
          code?: string
          configured_duration_minutes?: number | null
          created_at?: string
          criteria?: NonNullable<Json>
          date?: string
          duration_minutes?: number
          group_size?: number | null
          id?: string
          max_entries_per_team?: number
          name?: string
          performance_mode?: string | null
          schedule_completed_at?: string | null
          schedule_completed_by?: string | null
          schedule_started_at?: string | null
          schedule_status?: string
          stage_id?: string | null
          stage_name?: string
          status?: string
          time_slot?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      festival_config: {
        Row: {
          created_at: string
          default_locale: string
          enabled_locales: NonNullable<Json>
          id: string
          institution_name: string
          name: string
          registration_locked: boolean
          scoring_profile_id: string
          status: string
          theme_builder_enabled: boolean
          timezone: string
          updated_at: string
          year: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_locale?: string
          enabled_locales?: NonNullable<Json>
          id?: string
          institution_name?: string
          name?: string
          registration_locked?: boolean
          scoring_profile_id?: string
          status?: string
          theme_builder_enabled?: boolean
          timezone?: string
          updated_at?: string
          year?: string
        }
        Update: {
          created_at?: string
          default_locale?: string
          enabled_locales?: NonNullable<Json>
          id?: string
          institution_name?: string
          name?: string
          registration_locked?: boolean
          scoring_profile_id?: string
          status?: string
          theme_builder_enabled?: boolean
          timezone?: string
          updated_at?: string
          year?: string
        }
        Relationships: []
      }
      gallery_images: {
        Row: {
          album_id: string
          alt_text: string
          caption: string
          created_at: string
          file_size: number
          id: string
          image_url: string
          mime_type: string
          status: string
          storage_path: string
          title: string
          updated_at: string
          updated_by: string | null
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          album_id: string
          alt_text?: string
          caption?: string
          created_at?: string
          file_size?: number
          id: string
          image_url: string
          mime_type?: string
          status?: string
          storage_path: string
          title: string
          updated_at?: string
          updated_by?: string | null
          uploaded_by?: string
        }
        Update: {
          album_id?: string
          alt_text?: string
          caption?: string
          created_at?: string
          file_size?: number
          id?: string
          image_url?: string
          mime_type?: string
          status?: string
          storage_path?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          uploaded_by?: string
        }
        Relationships: []
      }
      green_room_assignments: {
        Row: {
          category_id: string
          category_name: string
          check_in_method: string | null
          checked_in_at: string
          checked_in_by: string
          checked_in_by_role: string
          chest_number: string
          code_index: number
          code_letter: string
          competition_code: string
          competition_id: string
          competition_name: string
          created_at: string
          group_leader_id: string | null
          group_member_ids: NonNullable<Json>
          group_member_snapshots: NonNullable<Json>
          group_members: NonNullable<Json>
          group_size: number | null
          id: string
          notes: string | null
          participant_id: string | null
          participant_name: string
          participant_name_snapshot: string | null
          qr_verified: boolean
          reassigned_at: string | null
          reassigned_from: string | null
          reassignment_reason: string | null
          registration_code: string
          registration_id: string
          stage_id: string
          stage_name: string
          status: string
          team_code: string
          team_id: string
          team_name: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string
          category_name?: string
          check_in_method?: string | null
          checked_in_at?: string
          checked_in_by?: string
          checked_in_by_role?: string
          chest_number?: string
          code_index: number
          code_letter: string
          competition_code?: string
          competition_id: string
          competition_name?: string
          created_at?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id: string
          notes?: string | null
          participant_id?: string | null
          participant_name?: string
          participant_name_snapshot?: string | null
          qr_verified?: boolean
          reassigned_at?: string | null
          reassigned_from?: string | null
          reassignment_reason?: string | null
          registration_code?: string
          registration_id: string
          stage_id?: string
          stage_name?: string
          status?: string
          team_code?: string
          team_id: string
          team_name?: string
          type?: string
          updated_at?: string
        }
        Update: {
          category_id?: string
          category_name?: string
          check_in_method?: string | null
          checked_in_at?: string
          checked_in_by?: string
          checked_in_by_role?: string
          chest_number?: string
          code_index?: number
          code_letter?: string
          competition_code?: string
          competition_id?: string
          competition_name?: string
          created_at?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id?: string
          notes?: string | null
          participant_id?: string | null
          participant_name?: string
          participant_name_snapshot?: string | null
          qr_verified?: boolean
          reassigned_at?: string | null
          reassigned_from?: string | null
          reassignment_reason?: string | null
          registration_code?: string
          registration_id?: string
          stage_id?: string
          stage_name?: string
          status?: string
          team_code?: string
          team_id?: string
          team_name?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "green_room_assignments_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "green_room_assignments_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      green_room_counters: {
        Row: {
          codes_allocated_at: string | null
          competition_id: string
          next_index: number
          reported_count: number
          reporting_closed_at: string | null
          reporting_closed_by: string | null
          reporting_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          codes_allocated_at?: string | null
          competition_id: string
          next_index?: number
          reported_count?: number
          reporting_closed_at?: string | null
          reporting_closed_by?: string | null
          reporting_status?: string
          updated_at?: string
        }
        Update: {
          codes_allocated_at?: string | null
          competition_id?: string
          next_index?: number
          reported_count?: number
          reporting_closed_at?: string | null
          reporting_closed_by?: string | null
          reporting_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "green_room_counters_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: true
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      green_room_reports: {
        Row: {
          category_id: string
          category_name: string
          check_in_method: string | null
          chest_number: string
          competition_code: string
          competition_id: string
          competition_name: string
          created_at: string
          group_leader_id: string | null
          group_member_ids: NonNullable<Json>
          group_member_snapshots: NonNullable<Json>
          group_members: NonNullable<Json>
          group_size: number | null
          id: string
          notes: string | null
          participant_id: string | null
          participant_name: string
          participant_name_snapshot: string | null
          qr_verified: boolean
          registration_code: string
          registration_id: string
          report_status: string
          reported_at: string
          reported_by: string
          reported_by_role: string
          stage_id: string
          stage_name: string
          team_code: string
          team_id: string
          team_name: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string
          category_name?: string
          check_in_method?: string | null
          chest_number?: string
          competition_code?: string
          competition_id: string
          competition_name?: string
          created_at?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id: string
          notes?: string | null
          participant_id?: string | null
          participant_name?: string
          participant_name_snapshot?: string | null
          qr_verified?: boolean
          registration_code?: string
          registration_id: string
          report_status?: string
          reported_at?: string
          reported_by?: string
          reported_by_role?: string
          stage_id?: string
          stage_name?: string
          team_code?: string
          team_id: string
          team_name?: string
          type?: string
          updated_at?: string
        }
        Update: {
          category_id?: string
          category_name?: string
          check_in_method?: string | null
          chest_number?: string
          competition_code?: string
          competition_id?: string
          competition_name?: string
          created_at?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id?: string
          notes?: string | null
          participant_id?: string | null
          participant_name?: string
          participant_name_snapshot?: string | null
          qr_verified?: boolean
          registration_code?: string
          registration_id?: string
          report_status?: string
          reported_at?: string
          reported_by?: string
          reported_by_role?: string
          stage_id?: string
          stage_name?: string
          team_code?: string
          team_id?: string
          team_name?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "green_room_reports_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "green_room_reports_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      judge_assignments: {
        Row: {
          access_code: string
          category_name: string
          competition_code: string
          competition_id: string
          competition_name: string
          created_at: string
          expires_at: string
          expires_at_ms: number
          id: string
          issued_at: string
          judge_id: string | null
          judge_name: string
          judge_phone: string
          last_draft_at: string | null
          revoke_reason: string | null
          revoked: boolean
          revoked_at: string | null
          revoked_by: string | null
          salt: string
          secret_hash: string
          stage_id: string | null
          stage_name: string
          status: string
          submitted_at: string | null
          type: string
          updated_at: string
          verification_hash: string | null
        }
        ComputedFields: never
        Insert: {
          access_code: string
          category_name?: string
          competition_code?: string
          competition_id: string
          competition_name?: string
          created_at?: string
          expires_at: string
          expires_at_ms: number
          id: string
          issued_at?: string
          judge_id?: string | null
          judge_name: string
          judge_phone?: string
          last_draft_at?: string | null
          revoke_reason?: string | null
          revoked?: boolean
          revoked_at?: string | null
          revoked_by?: string | null
          salt: string
          secret_hash: string
          stage_id?: string | null
          stage_name?: string
          status?: string
          submitted_at?: string | null
          type?: string
          updated_at?: string
          verification_hash?: string | null
        }
        Update: {
          access_code?: string
          category_name?: string
          competition_code?: string
          competition_id?: string
          competition_name?: string
          created_at?: string
          expires_at?: string
          expires_at_ms?: number
          id?: string
          issued_at?: string
          judge_id?: string | null
          judge_name?: string
          judge_phone?: string
          last_draft_at?: string | null
          revoke_reason?: string | null
          revoked?: boolean
          revoked_at?: string | null
          revoked_by?: string | null
          salt?: string
          secret_hash?: string
          stage_id?: string | null
          stage_name?: string
          status?: string
          submitted_at?: string | null
          type?: string
          updated_at?: string
          verification_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "judge_assignments_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "judge_assignments_judge_id_fkey"
            columns: ["judge_id"]
            isOneToOne: false
            referencedRelation: "judges"
            referencedColumns: ["id"]
          },
        ]
      }
      judges: {
        Row: {
          created_at: string
          email: string | null
          id: string
          name: string
          phone: string
          specialization: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          id: string
          name: string
          phone?: string
          specialization?: string
          status?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          phone?: string
          specialization?: string
          status?: string
        }
        Relationships: []
      }
      leaderboard: {
        Row: {
          color: string
          first_count: number
          group_points: number
          last_updated: string
          rank: number
          second_count: number
          solo_points: number
          team_code: string
          team_id: string
          team_name: string
          third_count: number
          total_points: number
        }
        ComputedFields: never
        Insert: {
          color?: string
          first_count?: number
          group_points?: number
          last_updated?: string
          rank?: number
          second_count?: number
          solo_points?: number
          team_code?: string
          team_id: string
          team_name?: string
          third_count?: number
          total_points?: number
        }
        Update: {
          color?: string
          first_count?: number
          group_points?: number
          last_updated?: string
          rank?: number
          second_count?: number
          solo_points?: number
          team_code?: string
          team_id?: string
          team_name?: string
          third_count?: number
          total_points?: number
        }
        Relationships: [
          {
            foreignKeyName: "leaderboard_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      mark_entries: {
        Row: {
          anonymous_roster: Json | null
          assignment_id: string
          category_name: string
          code_registration_snapshot: Json | null
          competition_code: string
          competition_id: string
          competition_name: string
          id: string
          is_final: boolean
          judge_name: string
          judge_phone: string
          remarks: string | null
          roster_version: string | null
          scores: NonNullable<Json>
          status: string
          submitted_at: string | null
          type: string
          updated_at: string
          verification_hash: string | null
        }
        ComputedFields: never
        Insert: {
          anonymous_roster?: Json | null
          assignment_id: string
          category_name?: string
          code_registration_snapshot?: Json | null
          competition_code?: string
          competition_id: string
          competition_name?: string
          id: string
          is_final?: boolean
          judge_name?: string
          judge_phone?: string
          remarks?: string | null
          roster_version?: string | null
          scores?: NonNullable<Json>
          status?: string
          submitted_at?: string | null
          type?: string
          updated_at?: string
          verification_hash?: string | null
        }
        Update: {
          anonymous_roster?: Json | null
          assignment_id?: string
          category_name?: string
          code_registration_snapshot?: Json | null
          competition_code?: string
          competition_id?: string
          competition_name?: string
          id?: string
          is_final?: boolean
          judge_name?: string
          judge_phone?: string
          remarks?: string | null
          roster_version?: string | null
          scores?: NonNullable<Json>
          status?: string
          submitted_at?: string | null
          type?: string
          updated_at?: string
          verification_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mark_entries_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "judge_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mark_entries_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_login_attempts: {
        Row: {
          count: number
          id: string
          updated_at: number
          window_start: number
        }
        ComputedFields: never
        Insert: {
          count?: number
          id: string
          updated_at: number
          window_start: number
        }
        Update: {
          count?: number
          id?: string
          updated_at?: number
          window_start?: number
        }
        Relationships: []
      }
      participants: {
        Row: {
          bib: string
          category_id: string
          category_name: string
          class_grade: string
          created_at: string
          division: string
          dob: string
          email: string
          erp_external_id: string | null
          id: string
          id_status: string
          name: string
          participant_remarks: string | null
          phone: string
          photo_url: string
          place: string | null
          registered_event_ids: NonNullable<Json>
          remarks: string | null
          team_code: string
          team_id: string
          team_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bib: string
          category_id: string
          category_name?: string
          class_grade?: string
          created_at?: string
          division?: string
          dob?: string
          email?: string
          erp_external_id?: string | null
          id: string
          id_status?: string
          name: string
          participant_remarks?: string | null
          phone?: string
          photo_url?: string
          place?: string | null
          registered_event_ids?: NonNullable<Json>
          remarks?: string | null
          team_code?: string
          team_id: string
          team_name?: string
          updated_at?: string
        }
        Update: {
          bib?: string
          category_id?: string
          category_name?: string
          class_grade?: string
          created_at?: string
          division?: string
          dob?: string
          email?: string
          erp_external_id?: string | null
          id?: string
          id_status?: string
          name?: string
          participant_remarks?: string | null
          phone?: string
          photo_url?: string
          place?: string | null
          registered_event_ids?: NonNullable<Json>
          remarks?: string | null
          team_code?: string
          team_id?: string
          team_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "participants_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participants_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      points_ledger: {
        Row: {
          bib: string
          candidate_name: string
          competition_code: string
          competition_id: string
          competition_name: string
          competition_type: string
          grade: string
          id: string
          points: number
          published_at: string
          rank: number | null
          registration_id: string
          result_id: string
          reversal_reason: string | null
          score: number
          scoring_profile_id: string | null
          scoring_profile_version: number | null
          status: string
          team_code: string
          team_id: string
          team_name: string
        }
        ComputedFields: never
        Insert: {
          bib?: string
          candidate_name?: string
          competition_code?: string
          competition_id: string
          competition_name?: string
          competition_type?: string
          grade?: string
          id: string
          points?: number
          published_at?: string
          rank?: number | null
          registration_id: string
          result_id: string
          reversal_reason?: string | null
          score?: number
          scoring_profile_id?: string | null
          scoring_profile_version?: number | null
          status?: string
          team_code?: string
          team_id: string
          team_name?: string
        }
        Update: {
          bib?: string
          candidate_name?: string
          competition_code?: string
          competition_id?: string
          competition_name?: string
          competition_type?: string
          grade?: string
          id?: string
          points?: number
          published_at?: string
          rank?: number | null
          registration_id?: string
          result_id?: string
          reversal_reason?: string | null
          score?: number
          scoring_profile_id?: string | null
          scoring_profile_version?: number | null
          status?: string
          team_code?: string
          team_id?: string
          team_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_ledger_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: false
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
        ]
      }
      poster_templates: {
        Row: {
          config: NonNullable<Json>
          id: string
          name: string
          released: boolean
          released_at: string | null
          released_config: Json | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          id: string
          name: string
          released?: boolean
          released_at?: string | null
          released_config?: Json | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          config?: NonNullable<Json>
          id?: string
          name?: string
          released?: boolean
          released_at?: string | null
          released_config?: Json | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      registrations: {
        Row: {
          category_id: string
          category_name: string
          chest_number: string
          code: string
          competition_id: string
          competition_name: string
          group_leader_id: string | null
          group_member_ids: NonNullable<Json>
          group_member_snapshots: NonNullable<Json>
          group_members: NonNullable<Json>
          group_size: number | null
          id: string
          participant_id: string | null
          participant_name: string
          registered_at: string
          status: string
          team_code: string
          team_id: string
          team_name: string
          type: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          category_name?: string
          chest_number?: string
          code: string
          competition_id: string
          competition_name?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id: string
          participant_id?: string | null
          participant_name?: string
          registered_at?: string
          status?: string
          team_code?: string
          team_id: string
          team_name?: string
          type: string
        }
        Update: {
          category_id?: string
          category_name?: string
          chest_number?: string
          code?: string
          competition_id?: string
          competition_name?: string
          group_leader_id?: string | null
          group_member_ids?: NonNullable<Json>
          group_member_snapshots?: NonNullable<Json>
          group_members?: NonNullable<Json>
          group_size?: number | null
          id?: string
          participant_id?: string | null
          participant_name?: string
          registered_at?: string
          status?: string
          team_code?: string
          team_id?: string
          team_name?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "registrations_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registrations_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      result_poster_drafts: {
        Row: {
          config: NonNullable<Json>
          result_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          result_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          config?: NonNullable<Json>
          result_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "result_poster_drafts_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: true
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
        ]
      }
      result_posters: {
        Row: {
          config: Json | null
          released: boolean
          released_at: string | null
          released_by: string | null
          result_id: string
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          config?: Json | null
          released?: boolean
          released_at?: string | null
          released_by?: string | null
          result_id: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          config?: Json | null
          released?: boolean
          released_at?: string | null
          released_by?: string | null
          result_id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "result_posters_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: true
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
        ]
      }
      results: {
        Row: {
          announced: boolean
          announced_at: string | null
          announced_by: string | null
          category_name: string
          competition_code: string
          competition_id: string
          competition_name: string
          created_at: string
          id: string
          marks_status: string
          poster_config: Json | null
          poster_released: boolean
          published_by: string | null
          published_date: string | null
          ranks: NonNullable<Json>
          result_status: string
          scoring_profile_id: string | null
          scoring_profile_version: number | null
          stage_name: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          announced?: boolean
          announced_at?: string | null
          announced_by?: string | null
          category_name?: string
          competition_code?: string
          competition_id: string
          competition_name?: string
          created_at?: string
          id: string
          marks_status?: string
          poster_config?: Json | null
          poster_released?: boolean
          published_by?: string | null
          published_date?: string | null
          ranks?: NonNullable<Json>
          result_status?: string
          scoring_profile_id?: string | null
          scoring_profile_version?: number | null
          stage_name?: string
          type?: string
          updated_at?: string
        }
        Update: {
          announced?: boolean
          announced_at?: string | null
          announced_by?: string | null
          category_name?: string
          competition_code?: string
          competition_id?: string
          competition_name?: string
          created_at?: string
          id?: string
          marks_status?: string
          poster_config?: Json | null
          poster_released?: boolean
          published_by?: string | null
          published_date?: string | null
          ranks?: NonNullable<Json>
          result_status?: string
          scoring_profile_id?: string | null
          scoring_profile_version?: number | null
          stage_name?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "results_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: true
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules: {
        Row: {
          category_name: string
          competition_id: string
          competition_name: string
          created_at: string
          date: string
          end_time: string
          id: string
          stage_id: string | null
          stage_name: string
          start_time: string
          status: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_name?: string
          competition_id: string
          competition_name?: string
          created_at?: string
          date?: string
          end_time?: string
          id: string
          stage_id?: string | null
          stage_name?: string
          start_time?: string
          status?: string
          type: string
          updated_at?: string
        }
        Update: {
          category_name?: string
          competition_id?: string
          competition_name?: string
          created_at?: string
          date?: string
          end_time?: string
          id?: string
          stage_id?: string | null
          stage_name?: string
          start_time?: string
          status?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      scoring_profiles: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          id: string
          is_legacy_preset: boolean
          name: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          id: string
          is_legacy_preset?: boolean
          name: string
          updated_at?: string
          version?: number
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          id?: string
          is_legacy_preset?: boolean
          name?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      settings: {
        Row: {
          is_public: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          is_public?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Update: {
          is_public?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      stages: {
        Row: {
          audio_visual_status: string
          capacity: number
          code: string
          created_at: string
          current_event: string | null
          id: string
          manager_name: string
          manager_phone: string
          name: string
          next_event: string | null
          stage_mode: string
          updated_at: string
          venue: string
        }
        ComputedFields: never
        Insert: {
          audio_visual_status?: string
          capacity?: number
          code: string
          created_at?: string
          current_event?: string | null
          id: string
          manager_name?: string
          manager_phone?: string
          name: string
          next_event?: string | null
          stage_mode?: string
          updated_at?: string
          venue?: string
        }
        Update: {
          audio_visual_status?: string
          capacity?: number
          code?: string
          created_at?: string
          current_event?: string | null
          id?: string
          manager_name?: string
          manager_phone?: string
          name?: string
          next_event?: string | null
          stage_mode?: string
          updated_at?: string
          venue?: string
        }
        Relationships: []
      }
      system_counters: {
        Row: {
          id: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          id: string
          updated_at?: string
          value?: number
        }
        Update: {
          id?: string
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      team_private: {
        Row: {
          activation_attempt_at: string | null
          activation_in_progress: boolean
          created_at: string
          failed_activation_attempts: number
          invitation_created_at: string | null
          invitation_expires_at: string | null
          invitation_message_id: string | null
          invitation_provider: string | null
          invitation_redeemed: boolean
          invitation_redeemed_at: string | null
          invitation_revoked_at: string | null
          invitation_sent_at: string | null
          invitation_status: string
          invitation_token_hash: string | null
          last_activation_error: string | null
          last_delivery_error: string | null
          locked_until: string | null
          manager_email: string | null
          manager_name: string | null
          manager_phone: string | null
          manager_uid: string | null
          portal_access: boolean
          provisioning_status: string
          team_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activation_attempt_at?: string | null
          activation_in_progress?: boolean
          created_at?: string
          failed_activation_attempts?: number
          invitation_created_at?: string | null
          invitation_expires_at?: string | null
          invitation_message_id?: string | null
          invitation_provider?: string | null
          invitation_redeemed?: boolean
          invitation_redeemed_at?: string | null
          invitation_revoked_at?: string | null
          invitation_sent_at?: string | null
          invitation_status?: string
          invitation_token_hash?: string | null
          last_activation_error?: string | null
          last_delivery_error?: string | null
          locked_until?: string | null
          manager_email?: string | null
          manager_name?: string | null
          manager_phone?: string | null
          manager_uid?: string | null
          portal_access?: boolean
          provisioning_status?: string
          team_id: string
          updated_at?: string
        }
        Update: {
          activation_attempt_at?: string | null
          activation_in_progress?: boolean
          created_at?: string
          failed_activation_attempts?: number
          invitation_created_at?: string | null
          invitation_expires_at?: string | null
          invitation_message_id?: string | null
          invitation_provider?: string | null
          invitation_redeemed?: boolean
          invitation_redeemed_at?: string | null
          invitation_revoked_at?: string | null
          invitation_sent_at?: string | null
          invitation_status?: string
          invitation_token_hash?: string | null
          last_activation_error?: string | null
          last_delivery_error?: string | null
          locked_until?: string | null
          manager_email?: string | null
          manager_name?: string | null
          manager_phone?: string | null
          manager_uid?: string | null
          portal_access?: boolean
          provisioning_status?: string
          team_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_private_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          code: string
          color: string
          created_at: string
          id: string
          name: string
          status: string
          updated_at: string
          zone: string
        }
        ComputedFields: never
        Insert: {
          code: string
          color?: string
          created_at?: string
          id: string
          name: string
          status?: string
          updated_at?: string
          zone?: string
        }
        Update: {
          code?: string
          color?: string
          created_at?: string
          id?: string
          name?: string
          status?: string
          updated_at?: string
          zone?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          assignment_id: string | null
          created_at: string
          disabled: boolean
          display_name: string
          email: string
          id: string
          is_chief_admin: boolean
          role: string
          status: string
          team_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          created_at?: string
          disabled?: boolean
          display_name?: string
          email: string
          id: string
          is_chief_admin?: boolean
          role: string
          status?: string
          team_id?: string | null
          updated_at?: string
        }
        Update: {
          assignment_id?: string | null
          created_at?: string
          disabled?: boolean
          display_name?: string
          email?: string
          id?: string
          is_chief_admin?: boolean
          role?: string
          status?: string
          team_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allocate_system_counter: {
        Args: { p_counter_id: string; p_default_start?: number }
        Returns: number
      }
      release_participant_login_attempt: {
        Args: {
          p_bib_key: string
          p_ip_key: string
          p_now_ms: number
          p_window_ms: number
        }
        Returns: undefined
      }
      reserve_participant_login_attempt: {
        Args: {
          p_bib_key: string
          p_bib_limit: number
          p_ip_key: string
          p_ip_limit: number
          p_now_ms: number
          p_window_ms: number
        }
        Returns: boolean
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

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
