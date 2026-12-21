type SectionPlaceholderProps = {
  title: string;
  description: string;
};

export function SectionPlaceholder({
  title,
  description,
}: SectionPlaceholderProps) {
  return (
    <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
      <p className="text-xs tracking-[0.16em] text-cyan-300/80 uppercase">
        Coming online
      </p>
      <h2 className="mt-3 text-xl font-medium tracking-tight text-zinc-50">
        {title}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
        {description} This section stays in the workspace shell until its
        workflow is connected.
      </p>
    </section>
  );
}
