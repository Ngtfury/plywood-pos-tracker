// Append the primary key so equal dates have deterministic page boundaries.
// PostgREST can impose a smaller server-side limit than the requested range.
export async function readPages(
  query: any,
  limit = Infinity,
): Promise<{ data: any[] }> {
  const data: any[] = [];
  const ordered = query.order("id");
  while (data.length < limit) {
    const size = Math.min(500, limit - data.length);
    const { data: page, error } = await ordered.range(
      data.length,
      data.length + size - 1,
    );
    if (error) {
      if (error.code === "PGRST103" && data.length) break;
      throw new Error(error.message);
    }
    if (!page?.length) break;
    data.push(...page);
    // Stop only on an empty page. PostgREST can cap pages below the requested size.
  }
  return { data };
}
