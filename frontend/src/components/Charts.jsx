import {
  Area, AreaChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

export function GrowthChart({ data }) {
  return <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
    <defs><linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0d9f6e" stopOpacity={0.17} /><stop offset="100%" stopColor="#0d9f6e" stopOpacity={0.01} /></linearGradient></defs>
    <CartesianGrid vertical={false} stroke="#edf0ee" strokeDasharray="3 5" /><XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#8b9691', fontSize: 11 }} dy={10} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#8b9691', fontSize: 11 }} tickFormatter={(value) => `${value / 1000}k`} />
    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e8eeea', fontSize: 12 }} /><Area type="monotone" dataKey="contacts" stroke="#0d9f6e" strokeWidth={2.5} fill="url(#growthFill)" activeDot={{ r: 5 }} />
  </AreaChart></ResponsiveContainer>
}

export function PerformanceChart({ data }) {
  return <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 10, right: 8, left: -20, bottom: 0 }}>
    <CartesianGrid vertical={false} stroke="#edf0ee" strokeDasharray="3 5" /><XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#8b9691', fontSize: 11 }} dy={10} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#8b9691', fontSize: 11 }} tickFormatter={(value) => `${value / 1000}k`} />
    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e8eeea', fontSize: 12 }} /><Line type="monotone" dataKey="sent" stroke="#0d9f6e" strokeWidth={2.4} dot={false} /><Line type="monotone" dataKey="read" stroke="#9bd8c2" strokeWidth={2.4} dot={false} />
  </LineChart></ResponsiveContainer>
}

export function SentimentChart() {
  return <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[{ value: 68 }, { value: 22 }, { value: 10 }]} dataKey="value" innerRadius={45} outerRadius={62} startAngle={90} endAngle={-270} paddingAngle={4} stroke="none"><Cell fill="#0d9f6e" /><Cell fill="#f3b95f" /><Cell fill="#e1e9e5" /></Pie></PieChart></ResponsiveContainer>
}

export function ReportChart({ data }) {
  return <ResponsiveContainer width="100%" height="100%"><AreaChart data={data}>
    <defs><linearGradient id="reportFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0d9f6e" stopOpacity={.16} /><stop offset="100%" stopColor="#0d9f6e" stopOpacity={0} /></linearGradient></defs>
    <CartesianGrid vertical={false} stroke="#edf0ee" /><XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#8b9691', fontSize: 11 }} /><Tooltip /><Area dataKey="sent" stroke="#0d9f6e" fill="url(#reportFill)" />
  </AreaChart></ResponsiveContainer>
}
