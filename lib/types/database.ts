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
      carousel_images: {
        Row: {
          alt: string
          created_at: string
          id: string
          sort_order: number
          src: string
        }
        Insert: {
          alt?: string
          created_at?: string
          id?: string
          sort_order?: number
          src: string
        }
        Update: {
          alt?: string
          created_at?: string
          id?: string
          sort_order?: number
          src?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          id: string
          role: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          id: string
          role?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          role?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          address: string
          address_line_1: string
          address_line_2: string
          amenities: string[]
          availability: boolean
          category: string
          check_in: string
          check_out: string
          city: string
          country: string
          created_at: string
          description: string
          email: string
          id: string
          images: string[]
          is_published: boolean
          landmark: string
          latitude: number | null
          locality: string
          location: string
          location_id: string | null
          longitude: number | null
          phone: string
          postal_code: string
          price: number
          rating: number
          reviews: number
          state: string
          title: string
          updated_at: string
        }
        Insert: {
          address?: string
          address_line_1?: string
          address_line_2?: string
          amenities?: string[]
          availability?: boolean
          category: string
          check_in?: string
          check_out?: string
          city?: string
          country?: string
          created_at?: string
          description?: string
          email?: string
          id?: string
          images?: string[]
          is_published?: boolean
          landmark?: string
          latitude?: number | null
          locality?: string
          location: string
          location_id?: string | null
          longitude?: number | null
          phone?: string
          postal_code?: string
          price?: number
          rating?: number
          reviews?: number
          state?: string
          title: string
          updated_at?: string
        }
        Update: {
          address?: string
          address_line_1?: string
          address_line_2?: string
          amenities?: string[]
          availability?: boolean
          category?: string
          check_in?: string
          check_out?: string
          city?: string
          country?: string
          created_at?: string
          description?: string
          email?: string
          id?: string
          images?: string[]
          is_published?: boolean
          landmark?: string
          latitude?: number | null
          locality?: string
          location?: string
          location_id?: string | null
          longitude?: number | null
          phone?: string
          postal_code?: string
          price?: number
          rating?: number
          reviews?: number
          state?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "property_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      property_categories: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      property_locations: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      property_reservations: {
        Row: {
          check_in_at: string
          check_out_at: string
          created_at: string
          created_by: string | null
          guest_email: string | null
          guest_name: string | null
          guest_phone: string | null
          id: string
          notes: string | null
          property_id: string
          reason: string | null
          source: string
          status: string
          timezone: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          check_in_at: string
          check_out_at: string
          created_at?: string
          created_by?: string | null
          guest_email?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          notes?: string | null
          property_id: string
          reason?: string | null
          source: string
          status?: string
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          check_in_at?: string
          check_out_at?: string
          created_at?: string
          created_by?: string | null
          guest_email?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          notes?: string | null
          property_id?: string
          reason?: string | null
          source?: string
          status?: string
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_reservations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_stay_categories: {
        Row: {
          category_id: string
          created_at: string
          id: string
          property_id: string
        }
        Insert: {
          category_id: string
          created_at?: string
          id?: string
          property_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          id?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_stay_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "stay_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_stay_categories_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_unavailable_dates: {
        Row: {
          blocked_date: string
          created_at: string
          guest_name: string
          guest_phone: string
          id: string
          property_id: string
          reason: string
          status: string
        }
        Insert: {
          blocked_date: string
          created_at?: string
          guest_name?: string
          guest_phone?: string
          id?: string
          property_id: string
          reason?: string
          status?: string
        }
        Update: {
          blocked_date?: string
          created_at?: string
          guest_name?: string
          guest_phone?: string
          id?: string
          property_id?: string
          reason?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_unavailable_dates_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      stay_categories: {
        Row: {
          cover_image_url: string
          created_at: string
          description: string
          display_order: number
          id: string
          is_active: boolean
          name: string
          seo_description: string
          seo_title: string
          slug: string
          updated_at: string
        }
        Insert: {
          cover_image_url?: string
          created_at?: string
          description?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name: string
          seo_description?: string
          seo_title?: string
          slug: string
          updated_at?: string
        }
        Update: {
          cover_image_url?: string
          created_at?: string
          description?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
          seo_description?: string
          seo_title?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      public_property_blocked_dates: {
        Row: {
          blocked_date: string | null
          property_id: string | null
        }
        Insert: {
          blocked_date?: string | null
          property_id?: string | null
        }
        Update: {
          blocked_date?: string | null
          property_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_unavailable_dates_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      acquire_property_availability_lock: {
        Args: {
          p_property_id: string
          p_secondary_property_id?: string
        }
        Returns: undefined
      }
      get_active_stay_categories_with_counts: {
        Args: never
        Returns: {
          cover_image_url: string
          description: string
          display_order: number
          id: string
          location_count: number
          name: string
          property_count: number
          seo_description: string
          seo_title: string
          slug: string
        }[]
      }
      get_public_property_blocked_dates: {
        Args: {
          p_from_date?: string
          p_property_id?: string
          p_to_date?: string
        }
        Returns: {
          blocked_date: string
          property_id: string
        }[]
      }
      get_stay_category_locations: {
        Args: {
          p_category_slug: string
        }
        Returns: {
          location_id: string
          location_name: string
          property_count: number
        }[]
      }
      get_unavailable_property_ids: {
        Args: {
          p_check_in: string
          p_check_out: string
        }
        Returns: {
          property_id: string
        }[]
      }
      is_admin: { Args: never; Returns: boolean }
      is_blocking_reservation_status: {
        Args: {
          p_status: string
        }
        Returns: boolean
      }
      replace_property_stay_categories: {
        Args: {
          p_category_ids: string[]
          p_property_id: string
        }
        Returns: {
          category_id: string
          created_at: string
          id: string
          property_id: string
        }[]
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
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
