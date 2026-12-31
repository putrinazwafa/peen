import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, string> = {};
    if (body.course_id !== undefined) updates.course_id = String(body.course_id).trim();
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title) {
        return NextResponse.json({ error: "Judul materi tidak boleh kosong." }, { status: 400 });
      }
      updates.title = title;
    }
    if (body.notes !== undefined) updates.notes = String(body.notes).trim();
    if (body.link_url !== undefined) updates.link_url = String(body.link_url).trim();

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("materials")
      .update(updates)
      .eq("id", id)
      .select("*, course:courses(id, code, name, lecturer)")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui materi.";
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
    const { error } = await supabase.from("materials").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus materi.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
