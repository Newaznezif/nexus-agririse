import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { Footer } from '@/components/Footer';

export default function PricingPage() {
  const tiers = [
    {
      name: "Public data",
      description: "Explore published agricultural data.",
      price: "Open access",
      features: ["Climate and weather views", "Market observations", "Geospatial layers", "Source status"],
      buttonText: "Explore data",
      buttonHref: "/dashboard/climate",
      popular: false,
    },
    {
      name: "Account workspace",
      description: "Work with your own datasets when account services are configured.",
      price: "Account",
      features: ["CSV uploads", "Stored analyses", "Country comparisons", "Available PDF exports"],
      buttonText: "Get Started",
      buttonHref: "/signup",
      popular: false,
    },
    {
      name: "Institutional enquiries",
      description: "Discuss requirements and pricing with the team.",
      price: "Enquire",
      features: ["Discuss institutional needs", "Request information about integrations"],
      buttonText: "Contact the team",
      buttonHref: "/contact",
      popular: false,
    },
  ];

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-zinc-950">
      <div className="container mx-auto px-6 py-32">
        <div className="text-center max-w-4xl mx-auto mb-20">
          <h1 className="text-5xl md:text-7xl font-black text-gray-900 dark:text-white mb-8 tracking-tight">
            Workspace access for <span className="text-emerald-600 dark:text-emerald-500">Every Scale</span>
          </h1>
          <p className="text-xl text-gray-600 dark:text-gray-400 leading-relaxed">
            Explore public data, create an account, or contact the team about institutional requirements.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3 max-w-[90rem] mx-auto">
          {tiers.map((tier) => (
            <div 
              key={tier.name}
              className={`relative flex flex-col p-6 sm:p-8 bg-white dark:bg-zinc-900 rounded-2xl border ${
                tier.popular 
                  ? 'border-emerald-500 shadow-xl shadow-emerald-500/20 z-10 ring-4 ring-emerald-500/5'
                  : 'border-gray-200 dark:border-zinc-800 shadow-xl'
              } transition-all duration-500 hover:-translate-y-2`}
            >
              {tier.popular && (
                <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-gradient-to-r from-emerald-500 to-teal-500 text-white px-6 py-2 rounded-full text-sm font-bold shadow-xl">
                  Account workspace
                </div>
              )}
              
              <div className="mb-10">
                <h3 className="text-3xl font-black text-gray-900 dark:text-white mb-3 tracking-tight">{tier.name}</h3>
                <p className="text-gray-500 dark:text-gray-400 text-base leading-relaxed">{tier.description}</p>
              </div>
              
              <div className="mb-12 flex items-baseline text-gray-900 dark:text-white">
                <span className="text-4xl font-black tracking-tighter sm:text-5xl">{tier.price}</span>
                {tier.price.includes('/') && <span className="text-xl text-gray-400 ml-2 font-medium">/month</span>}
              </div>
              
              <ul className="flex-1 space-y-6 mb-12">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex items-start">
                    <div className="bg-emerald-500/10 rounded-full p-1 mr-4 mt-0.5">
                      <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
                    </div>
                    <span className="text-gray-700 dark:text-gray-300 font-medium">{feature}</span>
                  </li>
                ))}
              </ul>
              
              <Link href={tier.buttonHref} className={`w-full rounded-xl px-4 py-3 text-center font-semibold transition-colors ${
                tier.popular ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'border border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800'
              }`}>
                {tier.buttonText}
              </Link>
            </div>
          ))}
        </div>
      </div>

      <Footer />
    </main>
  );
}
