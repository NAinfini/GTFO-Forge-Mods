import {createFileRoute} from '@tanstack/react-router';
import {AccountPage} from '../features/account/account-page.tsx';

export const Route = createFileRoute('/account')({
    component: () => (
        <div className="h-full" data-router-page="account" data-page="account">
            <AccountPage />
        </div>
    )
});
