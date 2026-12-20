import { WeatherForecast } from '@/components/data/WeatherForecast';

export const metadata = {
  title: 'Weather Forecasts · Nexus AgriRise',
  description: 'Daily Open-Meteo weather forecasts with source information.',
};

export default function ForecastsPage() {
  return <WeatherForecast />;
}
