import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

const VALID_COLORS = new Set(["pink", "cream", "sky", "lavender"]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = String(body.title).trim();
    if (body.content !== undefined) {
      const content = String(body.content).trim();
      if (!content) {
        return NextResponse.json({ error: "Isi catatan tidak boleh kosong." }, { status: 400 });
      }
      updates.content = content;
    }
    if (body.color !== undefined && VALID_COLORS.has(String(body.color))) {
      updates.color = String(body.color);
    }
    if (body.is_pinned !== undefined) {
      updates.is_pinned = Boolean(body.is_pinned);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("quick_notes")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui catatan.";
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
    const { error } = await supabase.from("quick_notes").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus catatan.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
