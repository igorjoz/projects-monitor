import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60dvh] items-center justify-center">
      <EmptyState
        icon={Compass}
        title="Page not found"
        hint="The page you're looking for doesn't exist."
        action={
          <Button variant="secondary" asChild>
            <Link to="/">Go home</Link>
          </Button>
        }
      />
    </div>
  );
}
