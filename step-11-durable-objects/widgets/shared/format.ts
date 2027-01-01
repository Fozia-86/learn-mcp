// One way to write money, so every widget shows it alike: Rs 4,250.
export function rupees(amount: number): string {
  return `Rs ${amount.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}
