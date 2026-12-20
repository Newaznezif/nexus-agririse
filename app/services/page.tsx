"use client";
import { ShieldCheck, Globe, BrainCircuit, UploadCloud, BarChart3, FileDown, CheckCircle2, ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDemoMode } from "@/context/DemoModeContext";
import { Button } from "@/components/Button";

const fadeUp = {
  hidden: { opacity: 0, y: 32 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, delay: i * 0.1 },
  }),
};

const services = [
  { icon: <BrainCircuit size={32} />, title: "AI analysis", tag: "Account",
    desc: "Generate a summary, trend and risk classification for a supported uploaded dataset when the AI service is configured.",
    bullets: ["CSV preview", "Stored analysis for signed-in accounts"] },
  { icon: <Globe size={32} />, title: "Market intelligence", tag: "Public data",
    desc: "Explore WFP-surveyed Ethiopian market prices with the publisher's units and survey dates.",
    bullets: ["Commodity and market filters", "Historical observations"] },
  { icon: <ShieldCheck size={32} />, title: "Climate monitoring", tag: "Public data",
    desc: "Review weather, drought indicators and their source and coverage information.",
    bullets: ["Weather forecasts", "Historical SPI and SPEI"] },
  { icon: <BarChart3 size={32} />, title: "Workspace analytics", tag: "Account",
    desc: "Compare countries represented in your stored datasets and review available insight classifications.",
    bullets: ["Country comparisons", "Dataset and insight summaries"] },
  { icon: <FileDown size={32} />, title: "Report export", tag: "Reports",
    desc: "Export available stored analyses or generate an evidence report when the required services are configured.",
    bullets: ["PDF export", "Source and coverage information for evidence reports"] },
  { icon: <UploadCloud size={32} />, title: "Dataset upload", tag: "Account",
    desc: "Preview CSV files before saving them to an authenticated account.",
    bullets: ["File type and size validation", "Upload and analysis status"] },
].map(service => ({
  ...service,
  tagColor: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  color: "from-emerald-500/10 to-teal-500/5 dark:from-emerald-900/20 dark:to-teal-900/10",
  border: "border-emerald-100 dark:border-emerald-900/40",
  iconColor: "text-emerald-600 dark:text-emerald-400",
}));

const useCases = [
  { role: "Agribusiness investors", desc: "Review published market observations and their coverage." },
  { role: "Traders", desc: "Compare available prices while checking units and survey dates." },
  { role: "Development organizations", desc: "Review source-backed evidence for a selected area." },
  { role: "Cooperatives", desc: "Explore market observations and upload supported datasets." },
  { role: "Policy teams", desc: "Review climate indicators and geographic coverage." },
  { role: "Data analysts", desc: "Compare stored datasets and inspect their analysis summaries." },
];

export default function ServicesPage() {
  const router = useRouter();
  const { isDemoMode, toggleDemoMode } = useDemoMode();

  return (
    <div className="flex flex-col bg-white dark:bg-black min-h-screen pt-20 overflow-x-hidden">

      {/* HERO */}
      <section className="py-24 container mx-auto px-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
          className="max-w-3xl mx-auto"
        >
          <span className="inline-block px-4 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 text-sm font-semibold mb-6 uppercase tracking-widest">
            What We Offer
          </span>
          <h1 className="text-5xl lg:text-6xl font-black mb-6 tracking-tight text-gray-900 dark:text-white">
            Intelligence services built for{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-600 to-blue-600">
              African agribusiness
            </span>
          </h1>
          <p className="text-xl text-gray-500 dark:text-gray-400 leading-relaxed max-w-2xl mx-auto mb-10">
            Explore available public data and account-based workspace tools.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button
              label="Open the workspace"
              onClick={() => router.push('/dashboard')}
              className="px-10 py-4 rounded-full shadow-xl shadow-emerald-500/20 text-base"
            />
            <Link href="/about">
              <button className="px-10 py-4 rounded-full border border-gray-200 dark:border-zinc-800 font-semibold hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors text-base w-full sm:w-auto">
                Meet the Team
              </button>
            </Link>
          </div>
        </motion.div>
      </section>

      {/* SERVICE CARDS */}
      <section className="py-8 pb-28 container mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {services.map((s, i) => (
            <motion.div
              key={s.title}
              variants={fadeUp}
              initial="hidden"
              whileInView="show"
              custom={i}
              viewport={{ once: true }}
              className={`bg-gradient-to-br ${s.color} border ${s.border} rounded-3xl p-8 hover:shadow-xl hover:-translate-y-1 transition-all duration-300`}
            >
              <div className="flex items-start justify-between mb-6">
                <div className={`p-3 bg-white dark:bg-zinc-900 rounded-2xl shadow-sm ${s.iconColor}`}>
                  {s.icon}
                </div>
                <span className={`text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full ${s.tagColor}`}>
                  {s.tag}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">{s.title}</h2>
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed mb-6">{s.desc}</p>
              <ul className="space-y-2.5">
                {s.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5 text-sm text-gray-600 dark:text-gray-400">
                    <CheckCircle2 size={15} className="text-emerald-500 mt-0.5 shrink-0" />
                    {b}
                  </li>
                ))}
              </ul>
            </motion.div>
          ))}
        </div>
      </section>

      {/* USE CASES */}
      <section className="py-28 bg-gray-50 dark:bg-zinc-950">
        <div className="container mx-auto px-6">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <span className="inline-block px-4 py-1.5 rounded-full bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 text-sm font-semibold mb-4 uppercase tracking-widest">
              Use Cases
            </span>
            <h2 className="text-4xl font-black tracking-tight text-gray-900 dark:text-white">
              Ways to use the workspace
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
            {useCases.map((u, i) => (
              <motion.div
                key={u.role}
                variants={fadeUp}
                initial="hidden"
                whileInView="show"
                custom={i}
                viewport={{ once: true }}
                className="bg-white dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 rounded-2xl p-7 hover:shadow-md transition-shadow"
              >
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <h3 className="font-bold text-gray-900 dark:text-white text-base">{u.role}</h3>
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{u.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* DEMO MODE HIGHLIGHT */}
      <section className="py-28 container mx-auto px-6">
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8 }}
              viewport={{ once: true }}
            >
              <span className="inline-block px-4 py-1.5 rounded-full bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-400 text-sm font-semibold mb-6 uppercase tracking-widest">
                Zero-Barrier Access
              </span>
              <h2 className="text-4xl font-black tracking-tight text-gray-900 dark:text-white mb-6">
                Explore everything with{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-600 to-purple-600">
                  Demo Mode
                </span>
              </h2>
              <p className="text-lg text-gray-500 dark:text-gray-400 leading-relaxed mb-8">
                Not ready to upload real data? Enable Demo Mode in the dashboard with a single toggle. You&apos;ll get access to pre-loaded illustrative agribusiness data without an account.
              </p>
              <div className="space-y-3 mb-8">
                {[
                  "Pre-loaded illustrative datasets",
                  "Full cross-border comparison intelligence",
                  "Illustrative stored insights and risk labels",
                  "Demo charts and comparisons",
                ].map((point) => (
                  <div key={point} className="flex items-start gap-2.5 text-sm text-gray-600 dark:text-gray-400">
                    <CheckCircle2 size={15} className="text-violet-500 mt-0.5 shrink-0" />
                    {point}
                  </div>
                ))}
              </div>
              <Button
                label="Launch Demo Mode"
                onClick={() => { if (!isDemoMode) toggleDemoMode(); router.push('/dashboard'); }}
                className="px-8 py-3.5 rounded-full shadow-lg shadow-violet-500/20 bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-sm"
              />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, x: 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8, delay: 0.1 }}
              viewport={{ once: true }}
              className="bg-gradient-to-br from-violet-50 to-purple-50 dark:from-violet-900/10 dark:to-purple-900/10 border border-violet-100 dark:border-violet-900/30 rounded-3xl p-8 space-y-4"
            >
              <div className="flex items-center gap-2 mb-4">
                <div className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
                <span className="text-xs font-bold text-violet-600 dark:text-violet-400 uppercase tracking-widest">Demo Mode Preview</span>
              </div>
              {[
                { title: "Dataset overview", summary: "Explore illustrative datasets in the demo workspace." },
                { title: "Country comparison", summary: "Compare the sample countries and their stored analyses." },
                { title: "Analytics", summary: "Review charts based on the illustrative demo records." },
              ].map(item => (
                <div key={item.title} className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-gray-100 dark:border-zinc-800">
                  <h3 className="mb-2 text-sm font-bold text-emerald-600 dark:text-emerald-400">{item.title}</h3>
                  <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">{item.summary}</p>
                </div>
              ))}
            </motion.div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 bg-zinc-950 text-white relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.08),transparent)] pointer-events-none" />
        <div className="container mx-auto px-6 text-center relative z-10">
          <h2 className="text-4xl font-black mb-4">Ready to get started?</h2>
          <p className="text-gray-400 text-lg mb-10 max-w-xl mx-auto">
            Create a free account and upload your first dataset — or jump straight into Demo Mode.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <button
              onClick={() => router.push('/signup')}
              className="px-10 py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-full transition-colors shadow-lg shadow-emerald-600/30"
            >
              Create Free Account
            </button>
            <button
              onClick={() => router.push('/dashboard')}
              className="px-10 py-4 bg-white/10 border border-white/20 font-semibold rounded-full hover:bg-white/20 transition-colors flex items-center justify-center gap-2"
            >
              Explore Demo Mode <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>

      <footer className="py-10 border-t border-gray-100 dark:border-zinc-900 text-center text-sm text-gray-500 bg-white dark:bg-black">
        <p>&copy; 2026 Nexus AgriRise Africa. All rights reserved.</p>
      </footer>
    </div>
  );
}
