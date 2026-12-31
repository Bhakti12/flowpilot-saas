import { Sparkles } from 'lucide-react';

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="relative flex min-h-screen flex-col justify-center overflow-hidden bg-gradient-to-br from-white via-blue-50/60 to-purple-50/50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-blue-400/20 blur-3xl" />
      <div className="pointer-events-none absolute top-1/3 -right-24 h-80 w-80 rounded-full bg-purple-400/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-pink-400/20 blur-3xl" />

      <div className="relative mx-auto w-full max-w-md">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-blue-200/70 bg-white/75 px-3.5 py-1.5 text-xs font-semibold text-blue-700 shadow-sm backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-purple-600" />
            <span>FlowPilot SaaS</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
          {subtitle ? <p className="mt-2 text-sm text-slate-600">{subtitle}</p> : null}
        </div>

        <div className="rounded-2xl border border-white/80 bg-white/75 p-6 shadow-xl shadow-blue-900/5 backdrop-blur-xl sm:p-8">
          {children}
        </div>
      </div>
    </div>
  );
}
