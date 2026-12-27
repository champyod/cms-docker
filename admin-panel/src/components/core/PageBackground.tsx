import { cn } from "@/lib/utils";

// Why the rest props: the authenticated shell needs a stable identity attribute
// on this element so a test and a reader's own tooling can find the shell root
// without matching on the gradient classes.
export function PageBackground({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div {...rest} className={cn("min-h-screen bg-background overflow-hidden relative", className)}>
             {children}
        </div>
    );
}

export function AuthBackground({ children }: { children: React.ReactNode }) {
    return (
         <div className="min-h-screen bg-background flex items-center justify-center p-4 relative overflow-hidden">
            {children}
        </div>
    )
}
