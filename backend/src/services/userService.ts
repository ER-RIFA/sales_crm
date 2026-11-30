import { User } from '../models/User.ts'

export interface SalesRepOption {
  id: string
  name: string
  email: string
}

export async function listSalesRepOptions(): Promise<SalesRepOption[]> {
  const salesReps = await User.find({ role: 'SALES_REP' })
    .select('_id name email')
    .lean()

  return salesReps.map((user) => ({
    id: user._id.toString(),
    name: user.name,
    email: user.email,
  }))
}
