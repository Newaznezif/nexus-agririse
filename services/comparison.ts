import type { Dataset, Insight } from '@/types';

export interface CountryData {
  country: string;
  datasets: Dataset[];
  insights: Insight[];
  riskLevel: string;
  latestTrend: string;
  datasetCount: number;
}

export interface ComparisonRow {
  country: string;
  product: string;
  avgPrice: string;
  marketTrend: string;
  riskLevel: string;
  opportunity: string;
}

export interface OpportunityGap {
  title: string;
  countries: string;
  tradePotential: string;
  suggestedAction: string;
}

export function compareCountries(datasets: Dataset[], insights: Insight[]): CountryData[] {
  const names = new Map<string, string>();
  for (const dataset of datasets) {
    const country = dataset.country?.trim();
    if (country && !['global', 'unspecified'].includes(country.toLowerCase())) {
      names.set(country.toLowerCase(), names.get(country.toLowerCase()) ?? country);
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b)).map((country) => {
    const countryDatasets = datasets.filter(
      (d) => d.country?.trim().toLowerCase() === country.toLowerCase()
    );
    const countryInsights = insights.filter((ins) =>
      countryDatasets.some((d) => d.id === ins.dataset_id)
    );

    const latestInsight = countryInsights[0];

    return {
      country,
      datasets: countryDatasets,
      insights: countryInsights,
      riskLevel: latestInsight?.risk_level || 'N/A',
      latestTrend: latestInsight?.trend || 'No trend data',
      datasetCount: countryDatasets.length,
    };
  });
}

export function buildComparisonRows(countryDataList: CountryData[]): ComparisonRow[] {
  const rows: ComparisonRow[] = [];

  for (const countryData of countryDataList) {
    for (const dataset of countryData.datasets) {
      const insight = countryData.insights.find((i) => i.dataset_id === dataset.id);
      rows.push({
        country: countryData.country,
        product: dataset.type || 'Agricultural CSV',
        avgPrice: 'See insight',
        marketTrend: insight?.trend || 'Pending',
        riskLevel: insight?.risk_level || 'N/A',
        opportunity: insight
          ? insight.summary.slice(0, 80) + '...'
          : 'Analyze dataset to generate insight',
      });
    }

    if (countryData.datasets.length === 0) {
      rows.push({
        country: countryData.country,
        product: '—',
        avgPrice: '—',
        marketTrend: '—',
        riskLevel: '—',
        opportunity: 'No datasets uploaded for this country',
      });
    }
  }

  return rows;
}

export function identifyOpportunities(countryDataList: CountryData[]): OpportunityGap[] {
  const withData = countryDataList.filter(c => c.insights.length > 0);
  const lowRisk = withData.filter(c => c.riskLevel === 'Low');
  const higherRisk = withData.filter(c => c.riskLevel === 'High' || c.riskLevel === 'Medium');
  return lowRisk.flatMap(low => higherRisk.map(high => ({
    title: `Risk classification comparison: ${low.country} and ${high.country}`,
    countries: `${low.country} & ${high.country}`,
    tradePotential: 'Unassessed',
    suggestedAction: `${low.country} is classified Low and ${high.country} is classified ${high.riskLevel}. Review the underlying datasets before assessing trade potential.`,
  })));
}
