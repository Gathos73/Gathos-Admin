"use client";

import { AlertIcon, RefreshIcon } from "@/components/icons";

export function AdminUnavailable() {
  return (
    <div className="state-page" role="alert">
      <div className="state-card">
        <span className="state-icon state-icon--error"><AlertIcon /></span>
        <p className="section-kicker">Administration</p>
        <h1>We couldn’t verify access</h1>
        <p>The admin service is temporarily unavailable. Try again in a moment.</p>
        <button className="button button--primary" type="button" onClick={() => window.location.reload()}>
          <RefreshIcon /> Try again
        </button>
      </div>
    </div>
  );
}
