import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { DAYS_OF_WEEK } from "@/types";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, string | null> = {};
    if (body.code !== undefined) updates.code = String(body.code).trim();
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) {
        return NextResponse.json({ error: "Nama MK tidak boleh kosong." }, { status: 400 });
      }
      updates.name = name;
    }
    if (body.day_of_week !== undefined) {
      const day = String(body.day_of_week).trim();
      if (!DAYS_OF_WEEK.includes(day as (typeof DAYS_OF_WEEK)[number])) {
        return NextResponse.json({ error: "Hari kuliah tidak valid." }, { status: 400 });
      }
      updates.day_of_week = day;
      updates.last_reminded_date = null;
    }
    if (body.start_time !== undefined) {
      updates.start_time = String(body.start_time).trim();
      updates.last_reminded_date = null;
    }
    if (body.end_time !== undefined) updates.end_time = String(body.end_time).trim();
    if (body.room !== undefined) updates.room = String(body.room).trim();
    if (body.lecturer !== undefined) updates.lecturer = String(body.lecturer).trim();

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("courses")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui MK.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("courses").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus MK.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
