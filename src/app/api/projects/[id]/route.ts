import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title) {
        return NextResponse.json({ error: "Judul proyek tidak boleh kosong." }, { status: 400 });
      }
      updates.title = title;
    }
    if (body.category !== undefined) updates.category = String(body.category).trim() || "KKP";
    if (body.supervisor !== undefined) updates.supervisor = String(body.supervisor).trim();
    if (body.target_date !== undefined) {
      updates.target_date = body.target_date ? String(body.target_date).trim() : null;
    }
    if (Array.isArray(body.milestones)) updates.milestones = body.milestones;
    if (Array.isArray(body.revisions)) updates.revisions = body.revisions;
    if (body.is_archived !== undefined) updates.is_archived = Boolean(body.is_archived);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("projects")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui proyek.";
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
    const { error } = await supabase.from("projects").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus proyek.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
