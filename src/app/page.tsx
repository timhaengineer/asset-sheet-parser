export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Asset Sheet Parser</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        Upload a messy IT asset spreadsheet (.xlsx or .csv) and get clean, reviewable asset data.
      </p>
    </main>
  );
}
