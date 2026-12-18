import { EthiopiaRegionMap } from '@/components/data/EthiopiaRegionMap';
import { VegetationAreaAnalysis } from '@/components/data/VegetationAreaAnalysis';

export const metadata = {
  title: 'Geospatial · Nexus AgriRise',
  description: 'Ethiopian administrative boundaries, satellite imagery, and boundary-based MODIS vegetation analysis.',
};

export default function MapPage() {
  return (
    <div className="space-y-6">
      <EthiopiaRegionMap />
      <VegetationAreaAnalysis />
    </div>
  );
}
