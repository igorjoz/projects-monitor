import { RANGES, type Range } from '@shared/constants';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function RangeTabs({ value, onChange }: { value: Range; onChange(r: Range): void }) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as Range)}>
      <TabsList aria-label="Range">
        {RANGES.map((r) => (
          <TabsTrigger key={r} value={r}>
            {r}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
