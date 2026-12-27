export function greet(name: string): string {
  return `Hello, ${name}! Welcome to InterPol.`;
}

if (process.env.NODE_ENV !== "test") {
  console.log(greet("World"));
}