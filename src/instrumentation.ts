export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { maybeAutoUpdate } = await import("./lib/dataUpdate");
  maybeAutoUpdate();
}
