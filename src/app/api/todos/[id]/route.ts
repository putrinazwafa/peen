import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

const VALID_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, unknown> = {};
    if (body.course_id !== undefined) {
      const raw = String(body.course_id ?? "").trim();
      updates.course_id = raw || null;
      if (raw) {
        updates.custom_label = "";
      }
    }
    if (body.custom_label !== undefined) {
      updates.custom_label = String(body.custom_label ?? "").trim();
    }
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title) {
        return NextResponse.json({ error: "Judul tugas tidak boleh kosong." }, { status: 400 });
      }
      updates.title = title;
    }
    if (body.notes !== undefined) updates.notes = String(body.notes).trim();
    if (body.due_at !== undefined) {
      const parsed = new Date(String(body.due_at));
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "Tanggal deadline tidak valid." }, { status: 400 });
      }
      updates.due_at = parsed.toISOString();
      // Reset flag pengingat agar jadwal yang diedit tetap diingatkan pada waktu barunya
      updates.reminded_soon_at = null;
      updates.reminded_due_at = null;
    }
    if (body.priority !== undefined) {
      const priority = String(body.priority).trim().toLowerCase();
      if (!VALID_PRIORITIES.has(priority)) {
        return NextResponse.json({ error: "Prioritas tidak valid." }, { status: 400 });
      }
      updates.priority = priority;
    }
    if (body.is_completed !== undefined) {
      const done = Boolean(body.is_completed);
      updates.is_completed = done;
      updates.completed_at = done ? new Date().toISOString() : null;
      if (!done) {
        updates.reminded_soon_at = null;
        updates.reminded_due_at = null;
      }
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("todos")
      .update(updates)
      .eq("id", id)
      .select(
        "*, course:courses(id, code, name, lecturer, day_of_week, start_time, end_time, room)"
      )
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui tugas.";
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
    const { error } = await supabase.from("todos").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus tugas.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
