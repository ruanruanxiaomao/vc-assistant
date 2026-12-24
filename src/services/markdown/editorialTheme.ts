/**
 * Warm-paper / warm-charcoal palettes for ECharts and Mermaid so generated
 * charts read like editorial illustrations instead of default dashboard output.
 */

const COPPER = '#a8503f'
const COPPER_DARK = '#e08262'
const SAGE = '#6f8f60'
const OCHRE = '#c07a3e'
const SLATE = '#5b7689'
const UMBER = '#8a6a4c'
const ROSE = '#b0685c'

const chartColors = (dark: boolean) => [
  dark ? COPPER_DARK : COPPER,
  dark ? '#93ad82' : SAGE,
  dark ? '#d99a5e' : OCHRE,
  dark ? '#85a1b6' : SLATE,
  dark ? '#d2958a' : ROSE,
  dark ? '#b99c7f' : UMBER,
]

/** ECharts option defaults shared by both editorial themes. */
export const editorialChartTheme = (dark: boolean) => {
  const text = dark ? '#e6ded2' : '#2f2821'
  const secondary = dark ? '#b8ad9e' : '#6b6053'
  const muted = dark ? '#928879' : '#8f8373'
  const line = dark ? 'rgba(244, 238, 227, 0.14)' : 'rgba(94, 74, 52, 0.16)'
  const grid = dark ? 'rgba(244, 238, 227, 0.09)' : 'rgba(94, 74, 52, 0.11)'
  const surface = dark ? 'rgba(38, 35, 31, 0.96)' : 'rgba(255, 253, 248, 0.97)'
  const axisLine = dark ? 'rgba(244, 238, 227, 0.22)' : 'rgba(94, 74, 52, 0.28)'
  return {
    color: chartColors(dark),
    backgroundColor: 'transparent',
    textStyle: {
      fontFamily:
        "'HarmonyOS Sans SC', 'MiSans', 'Noto Sans SC', 'PingFang SC', system-ui, sans-serif",
      color: text,
    },
    title: {
      textStyle: { color: text, fontWeight: 500, fontSize: 15 },
      subtextStyle: { color: muted, fontSize: 12 },
    },
    legend: {
      textStyle: { color: secondary, fontSize: 12 },
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 6,
      itemGap: 14,
      pageTextStyle: { color: muted },
      pageIconColor: COPPER,
      pageIconInactiveColor: line,
    },
    tooltip: {
      backgroundColor: surface,
      borderColor: line,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: text, fontSize: 12 },
      extraCssText:
        'border-radius:10px;box-shadow:0 14px 34px -12px rgba(28,24,19,.32);backdrop-filter:blur(12px);',
      axisPointer: {
        lineStyle: { color: line },
        crossStyle: { color: line },
        shadowStyle: { color: grid },
      },
    },
    grid: { left: 14, right: 18, top: 40, bottom: 10, containLabel: true },
    categoryAxis: {
      axisLine: { lineStyle: { color: axisLine } },
      axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11, margin: 10 },
      splitLine: { show: false },
      splitArea: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11, margin: 10 },
      splitLine: { lineStyle: { color: grid, type: [2, 4] } },
      splitArea: { show: false },
    },
    line: {
      lineStyle: { width: 2 },
      symbol: 'circle',
      symbolSize: 6,
      smooth: 0.35,
      emphasis: { focus: 'series' },
    },
    bar: {
      itemStyle: { borderRadius: [3, 3, 0, 0] },
      emphasis: { focus: 'series' },
    },
    pie: {
      itemStyle: { borderColor: dark ? '#26231f' : '#fffdf8', borderWidth: 2 },
      label: { color: secondary },
      labelLine: { lineStyle: { color: line } },
    },
    scatter: { symbolSize: 9 },
    radar: {
      axisName: { color: secondary },
      splitLine: { lineStyle: { color: grid } },
      splitArea: { areaStyle: { color: [grid, 'transparent'] } },
      axisLine: { lineStyle: { color: line } },
    },
  }
}

/** Register `editorial-light` / `editorial-dark` on the dynamically loaded ECharts module. */
export const registerEditorialThemes = (echarts: {
  registerTheme: (name: string, theme: object) => void
}) => {
  echarts.registerTheme('editorial-light', editorialChartTheme(false))
  echarts.registerTheme('editorial-dark', editorialChartTheme(true))
}

/** Mermaid `base` theme variables tuned to the same paper/charcoal palette. */
export const editorialMermaidConfig = (dark: boolean) => {
  const text = dark ? '#e6ded2' : '#2f2821'
  const secondary = dark ? '#c4b9aa' : '#6b6053'
  const surface = dark ? '#26231f' : '#fffdf8'
  const elevated = dark ? '#2f2b26' : '#f1ebe1'
  const line = dark ? 'rgba(244, 238, 227, 0.22)' : 'rgba(94, 74, 52, 0.24)'
  const primary = dark ? '#3d322c' : '#f4ece1'
  const secondaryFill = dark ? '#333a32' : '#eaf0e5'
  const tertiaryFill = dark ? '#35322c' : '#f3eee6'
  const note = dark ? '#383029' : '#f7edcf'
  const accent = dark ? COPPER_DARK : COPPER
  const colors = chartColors(dark)
  return {
    theme: 'base' as const,
    themeVariables: {
      darkMode: dark,
      background: surface,
      fontFamily:
        "'HarmonyOS Sans SC', 'MiSans', 'Noto Sans SC', 'PingFang SC', system-ui, sans-serif",
      fontSize: '14px',
      primaryColor: primary,
      primaryTextColor: text,
      primaryBorderColor: dark ? '#9a6350' : '#c98f7d',
      secondaryColor: secondaryFill,
      secondaryTextColor: text,
      secondaryBorderColor: line,
      tertiaryColor: tertiaryFill,
      tertiaryTextColor: text,
      tertiaryBorderColor: line,
      mainBkg: primary,
      nodeBorder: dark ? '#9a6350' : '#c98f7d',
      nodeTextColor: text,
      textColor: text,
      lineColor: dark ? '#b08c74' : '#8d7b69',
      arrowheadColor: dark ? '#b08c74' : '#8d7b69',
      edgeLabelBackground: surface,
      clusterBkg: elevated,
      clusterBorder: line,
      titleColor: text,
      actorBkg: primary,
      actorBorder: accent,
      actorTextColor: text,
      actorLineColor: line,
      signalColor: dark ? '#c9b8a6' : '#5c5145',
      signalTextColor: text,
      labelBoxBkgColor: primary,
      labelBoxBorderColor: accent,
      labelTextColor: text,
      loopTextColor: secondary,
      noteBkgColor: note,
      noteBorderColor: dark ? '#8a6f4b' : '#d8b98a',
      noteTextColor: text,
      activationBkgColor: dark ? '#44342d' : '#f0e1d7',
      activationBorderColor: accent,
      sequenceNumberColor: surface,
      pie1: colors[0],
      pie2: colors[1],
      pie3: colors[2],
      pie4: colors[3],
      pie5: colors[4],
      pie6: colors[5],
      pie7: colors[1],
      pie8: colors[2],
      pie9: colors[3],
      pie10: colors[4],
      pie11: colors[5],
      pie12: colors[0],
    },
  }
}
