import React from 'react';
import { Link } from 'react-router-dom';
import { ScanLine } from 'lucide-react';
import DemoProductLibrary from '../components/DemoProductLibrary';
import { SectionHeader, Button } from '../components/ui/Primitives';

export default function DemoLibraryPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader
          eyebrow="DEMO PRODUCT LIBRARY"
          title="Test GymScan on 20 sample supplement formulas"
          subtitle="Browse fictional gym supplements across isolates, mass gainers, pre-workouts, amino-spiked tubs, and WADA-prohibited labels — scored live without a camera."
        />
        <Link to="/scan">
          <Button variant="secondary" size="sm">
            <ScanLine className="w-3.5 h-3.5" />
            <span>Scan Real Label Photo</span>
          </Button>
        </Link>
      </div>

      <DemoProductLibrary />
    </div>
  );
}
