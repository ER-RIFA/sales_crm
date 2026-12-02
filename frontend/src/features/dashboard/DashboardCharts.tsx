// Dashboard charts built on ReUI chart patterns (https://reui.io/components/chart,
// MIT): gradient bars (c-chart-7), dotted gradient area (c-chart-16),
// active-segment donut (c-chart-22) and radial score (c-chart-25).
// Colours stay within DESIGN.md: sage tints, graphite and hairline only.
import { useId, useState } from 'react'
import type { SVGProps } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { PieSectorDataItem } from 'recharts'
import { ChartContainer, ChartTooltipCard } from '../../components/ui/chart'
import { usePrefersReducedMotion } from '../../components/ui/usePrefersReducedMotion'
import { formatPercent, formatWeek } from './chartFormat'
import type { ChartConfig } from '../../components/ui/chart'

const SAGE_SCALE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]

// Recharts passes these to custom tooltip content.
interface TooltipContentProps<T> {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: T }>
}

/* ------------------------------------------------------------------ */
/* Open Deals by Stage: gradient bars (ReUI c-chart-7)                 */
/* ------------------------------------------------------------------ */

interface StageDatum {
  stage: string
  count: number
}

function GradientBar(props: SVGProps<SVGRectElement> & { gradientId?: string }) {
  const { x, y, width, height, gradientId } = props
  const barHeight = Number(height)
  if (!barHeight || barHeight <= 0) return null

  return (
    <rect
      fill={`url(#${gradientId})`}
      height={barHeight}
      rx={6}
      ry={6}
      stroke="var(--color-deals)"
      strokeOpacity={0.35}
      width={Number(width)}
      x={Number(x)}
      y={Number(y)}
    />
  )
}

export function StageBarChart({ data, total }: { data: StageDatum[]; total: number }) {
  const gradientId = `stage-gradient-${useId().replace(/:/g, '')}`
  const reducedMotion = usePrefersReducedMotion()
  const config = { deals: { label: 'Deals', color: 'var(--chart-1)' } } satisfies ChartConfig

  return (
    <ChartContainer className="h-60" config={config}>
      <BarChart barCategoryGap="22%" data={data} margin={{ top: 24, right: 4, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-deals)" stopOpacity={0.9} />
            <stop offset="55%" stopColor="var(--color-deals)" stopOpacity={0.5} />
            <stop offset="100%" stopColor="var(--color-deals)" stopOpacity={0.18} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis
          axisLine={false}
          dataKey="stage"
          fontSize={11}
          interval={0}
          tickLine={false}
          tickMargin={10}
        />
        <YAxis allowDecimals={false} hide />
        <Tooltip
          content={({ active, payload }: TooltipContentProps<StageDatum>) => {
            const row = active ? payload?.[0]?.payload : undefined
            if (!row) return null
            return (
              <ChartTooltipCard
                rows={[
                  { key: 'count', label: 'Open Deals', value: row.count, color: 'var(--chart-1)' },
                  {
                    key: 'share',
                    label: 'Share of pipeline',
                    value: formatPercent(row.count, total),
                    color: 'var(--chart-4)',
                  },
                ]}
                title={row.stage}
              />
            )
          }}
          cursor={false}
        />
        <Bar
          animationDuration={700}
          dataKey="count"
          fill="var(--color-deals)"
          isAnimationActive={!reducedMotion}
          shape={<GradientBar gradientId={gradientId} />}
        >
          <LabelList
            className="tabular-nums"
            dataKey="count"
            fill="#1a1a1a"
            fontSize={12}
            offset={8}
            position="top"
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}

/* ------------------------------------------------------------------ */
/* Open Deals by Owner: active-segment donut (ReUI c-chart-22)         */
/* ------------------------------------------------------------------ */

export interface OwnerDatum {
  key: string
  label: string
  count: number
}

export function OwnerDonutChart({ data, total }: { data: OwnerDatum[]; total: number }) {
  const reducedMotion = usePrefersReducedMotion()
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const config = Object.fromEntries(
    data.map((row, index) => [
      `owner${index}`,
      { label: row.label, color: SAGE_SCALE[index % SAGE_SCALE.length] },
    ]),
  ) satisfies ChartConfig
  const chartData = data.map((row, index) => ({
    ...row,
    fill: `var(--color-owner${index})`,
    swatch: SAGE_SCALE[index % SAGE_SCALE.length],
  }))
  const activeRow = chartData.find((row) => row.key === activeKey)

  return (
    <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <div className="relative mx-auto aspect-square w-full max-w-52">
        <ChartContainer className="h-full" config={config}>
          <PieChart>
            {/* Tooltip draws nothing: it only drives the hover state; the centre label shows details. */}
            <Tooltip content={() => null} cursor={false} />
            <Pie
              activeShape={({ outerRadius = 0, ...props }: PieSectorDataItem) => (
                <Sector {...props} outerRadius={outerRadius + 7} />
              )}
              animationDuration={800}
              cornerRadius={5}
              data={chartData}
              dataKey="count"
              innerRadius="62%"
              isAnimationActive={!reducedMotion}
              nameKey="label"
              onMouseEnter={(_, index) => setActiveKey(chartData[index]?.key ?? null)}
              onMouseLeave={() => setActiveKey(null)}
              outerRadius="88%"
              paddingAngle={data.length > 1 ? 3 : 0}
              stroke="#ffffff"
              strokeWidth={2}
            >
              {chartData.map((row) => (
                <Cell
                  fill={row.fill}
                  key={row.key}
                  opacity={activeKey && activeKey !== row.key ? 0.45 : 1}
                />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          {activeRow ? (
            <>
              <span className="text-[26px] font-medium leading-none tabular-nums text-ink-black">
                {activeRow.count.toLocaleString()}
              </span>
              <span className="mt-1 max-w-[6.5rem] truncate text-xs text-graphite">
                {activeRow.label}
              </span>
              <span className="text-[11px] tabular-nums text-pebble">
                {formatPercent(activeRow.count, total)} of open Deals
              </span>
            </>
          ) : (
            <>
              <span className="text-[26px] font-medium leading-none tabular-nums text-ink-black">
                {total.toLocaleString()}
              </span>
              <span className="mt-1 text-xs text-pebble">open Deals</span>
            </>
          )}
        </div>
      </div>

      <ul className="divide-y divide-slate-100">
        {chartData.map((row) => (
          <li
            className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            key={row.key}
            onMouseEnter={() => setActiveKey(row.key)}
            onMouseLeave={() => setActiveKey(null)}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: row.swatch }}
              />
              <span className="truncate text-sm font-medium text-slate-700">{row.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
              <span className="text-sm font-medium text-ink-black">{row.count}</span>
              <span className="w-9 text-right text-xs text-pebble">
                {formatPercent(row.count, total)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Deals Won per Week: dotted gradient area (ReUI c-chart-16)          */
/* ------------------------------------------------------------------ */

interface WeekDatum {
  weekStart: string
  count: number
}

export function WeeklyWinsAreaChart({ data }: { data: WeekDatum[] }) {
  const gradientId = `wins-gradient-${useId().replace(/:/g, '')}`
  const reducedMotion = usePrefersReducedMotion()
  const config = { wins: { label: 'Deals won', color: 'var(--chart-1)' } } satisfies ChartConfig
  const chartData = data.map((week) => ({ ...week, label: formatWeek(week.weekStart) }))

  return (
    <ChartContainer className="h-56" config={config}>
      <AreaChart data={chartData} margin={{ top: 20, right: 16, bottom: 0, left: 16 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="5%" stopColor="var(--color-wins)" stopOpacity={0.32} />
            <stop offset="95%" stopColor="var(--color-wins)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis
          axisLine={false}
          dataKey="label"
          interval="preserveStartEnd"
          padding={{ left: 12, right: 12 }}
          tickLine={false}
          tickMargin={10}
        />
        <YAxis allowDecimals={false} domain={[0, 'dataMax + 1']} hide />
        <Tooltip
          content={({ active, payload }: TooltipContentProps<WeekDatum & { label: string }>) => {
            const row = active ? payload?.[0]?.payload : undefined
            if (!row) return null
            return (
              <ChartTooltipCard
                rows={[{ key: 'won', label: 'Deals won', value: row.count, color: 'var(--chart-1)' }]}
                title={`Week of ${row.label}`}
              />
            )
          }}
          cursor={{ stroke: '#e3e3e3', strokeDasharray: '3 3' }}
        />
        <Area
          activeDot={{ r: 6, fill: 'var(--color-wins)', stroke: '#ffffff', strokeWidth: 3 }}
          animationDuration={900}
          dataKey="count"
          dot={{ r: 3.5, fill: 'var(--color-wins)', stroke: '#ffffff', strokeWidth: 2 }}
          fill={`url(#${gradientId})`}
          isAnimationActive={!reducedMotion}
          stroke="var(--color-wins)"
          strokeWidth={2}
          type="monotone"
        />
      </AreaChart>
    </ChartContainer>
  )
}

/* ------------------------------------------------------------------ */
/* Radial score ring (ReUI c-chart-25)                                 */
/* ------------------------------------------------------------------ */

interface RadialScoreProps {
  percent: number
  caption: string
}

export function RadialScore({ percent, caption }: RadialScoreProps) {
  const gradientId = `radial-gradient-${useId().replace(/:/g, '')}`
  const reducedMotion = usePrefersReducedMotion()
  const clamped = Math.max(0, Math.min(100, percent))
  const config = { score: { label: caption, color: 'var(--chart-1)' } } satisfies ChartConfig

  return (
    <div className="relative mx-auto aspect-square w-full max-w-44">
      <ChartContainer className="h-full" config={config}>
        <RadialBarChart
          barSize={14}
          data={[{ name: 'score', value: clamped }]}
          endAngle={-270}
          innerRadius="74%"
          outerRadius="100%"
          startAngle={90}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="var(--color-score)" stopOpacity={0.55} />
              <stop offset="100%" stopColor="var(--color-score)" stopOpacity={1} />
            </linearGradient>
          </defs>
          <PolarAngleAxis angleAxisId={0} domain={[0, 100]} tick={false} type="number" />
          <RadialBar
            animationDuration={900}
            background={{ fill: '#f6f6f6' }}
            cornerRadius={10}
            dataKey="value"
            fill={`url(#${gradientId})`}
            isAnimationActive={!reducedMotion}
          />
        </RadialBarChart>
      </ChartContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[28px] font-medium leading-none tabular-nums text-ink-black">
          {Math.round(clamped)}%
        </span>
        <span className="mt-1 text-xs text-pebble">{caption}</span>
      </div>
    </div>
  )
}
