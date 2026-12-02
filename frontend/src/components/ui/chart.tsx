// Chart primitives adapted from the shadcn/ui chart component used by ReUI
// (https://reui.io/components/chart, MIT licensed), restyled with the
// project's DESIGN.md tokens: sage tints only, hairline grid, Inter labels.
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { ResponsiveContainer } from 'recharts'

export type ChartConfig = Record<string, { label: string; color: string }>

interface ChartContainerProps {
  config: ChartConfig
  className?: string
  children: ReactElement
}

// Exposes each series colour as --color-<key>, as the shadcn primitive does.
export function ChartContainer({ config, className = '', children }: ChartContainerProps) {
  const colorVariables = Object.fromEntries(
    Object.entries(config).map(([key, { color }]) => [`--color-${key}`, color]),
  ) as CSSProperties

  return (
    <div
      aria-hidden="true"
      className={`crm-chart w-full text-xs ${className}`}
      style={colorVariables}
    >
      <ResponsiveContainer height="100%" width="100%">
        {children}
      </ResponsiveContainer>
    </div>
  )
}

interface ChartTooltipRow {
  key: string
  label: string
  value: ReactNode
  color: string
}

interface ChartTooltipCardProps {
  title?: ReactNode
  rows: ChartTooltipRow[]
}

export function ChartTooltipCard({ title, rows }: ChartTooltipCardProps) {
  return (
    <div className="min-w-40 rounded-lg border border-hairline bg-paper-white px-3 py-2.5 text-xs shadow-sm">
      {title && (
        <p className="mb-2 border-b border-hairline pb-2 font-medium text-ink-black">{title}</p>
      )}
      <ul className="space-y-1.5">
        {rows.map((row) => (
          <li className="flex items-center justify-between gap-4" key={row.key}>
            <span className="flex items-center gap-1.5 text-graphite">
              <span
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: row.color }}
              />
              {row.label}
            </span>
            <span className="font-medium tabular-nums text-ink-black">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
