"use client";

import { useState } from 'react';
import Link from 'next/link';
import { LocationPicker, type SelectedPlace } from './LocationPicker';
import { ProvenanceLabel, SourceUnavailable } from './ProvenanceLabel';
import { dayLabel, fmt, Loading, Panel, Refreshing } from './ui';
import { useLiveData } from '@/hooks/useLiveData';

interface ForecastPayload {
  daily: {
    date: string;
    isForecast: boolean;
    precipitationSumMm: number | null;
    precipitationProbabilityMaxPct: number | null;
    temperatureMinC: number | null;
    temperatureMaxC: number | null;
  }[];
}

export function WeatherForecast() {
  const [place, setPlace] = useState<SelectedPlace>({
    name: 'Addis Ababa', admin1: 'Addis Ababa', admin2: 'Addis Ababa', latitude: 9.02, longitude: 38.75,
  });
  const location = place.admin1
    ? `place=${encodeURIComponent(place.name)}`
    : `lat=${place.latitude}&lon=${place.longitude}`;
  const forecast = useLiveData<ForecastPayload>(`/api/data/weather?${location}&days=7&pastDays=0&hourly=0`);
  const days = forecast.data?.daily.filter(day => day.isForecast) ?? [];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Weather forecasts</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-zinc-400">
          Open-Meteo daily model forecasts. Values can change with each model run and are not measured rainfall.
        </p>
      </header>
      <LocationPicker value={place} onChange={setPlace} />
      <Panel title={`Daily outlook · ${place.name}`} right={forecast.refreshing && <Refreshing />}
        hint="Rain probability is the maximum daily probability supplied by the publisher.">
        {forecast.loading ? <Loading label="Loading forecast" /> : forecast.error
          ? <SourceUnavailable error={forecast.error} source="Open-Meteo" />
          : days.length === 0
            ? <p role="status">No forecast days were returned for this location.</p>
            : <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead><tr><th className="p-2">Date</th><th className="p-2">Min °C</th><th className="p-2">Max °C</th><th className="p-2">Rain mm</th><th className="p-2">Rain probability</th></tr></thead>
                    <tbody>{days.map(day => (
                      <tr key={day.date} className="border-t border-slate-200 dark:border-zinc-800">
                        <th scope="row" className="whitespace-nowrap p-2">{dayLabel(day.date)}</th>
                        <td className="p-2">{fmt(day.temperatureMinC)}</td>
                        <td className="p-2">{fmt(day.temperatureMaxC)}</td>
                        <td className="p-2">{fmt(day.precipitationSumMm)}</td>
                        <td className="p-2">{day.precipitationProbabilityMaxPct === null ? '—' : `${fmt(day.precipitationProbabilityMaxPct, 0)}%`}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <div className="mt-3"><ProvenanceLabel provenance={forecast.provenance} /></div>
              </>}
      </Panel>
      <p className="text-sm text-slate-600 dark:text-zinc-400">
        Historical indicators are available in <Link className="underline" href="/dashboard/climate">Climate monitoring</Link>.
        Commodity price forecasts are not available. See <Link className="underline" href="/dashboard/market">Market Intelligence</Link> for published prices.
      </p>
    </div>
  );
}
