# Real UPI mandate capability (not implemented)

FRIENDS FUND does not initiate recurring UPI debits. A personal UPI ID and the Firebase Spark plan are not sufficient to create or collect a real UPI mandate.

A production mandate flow requires a registered merchant account with a supported payment gateway or acquiring bank, a server-side integration, mandate creation and authorization through the provider's approved UPI flow, authenticated webhook delivery with signature verification, idempotent event processing, mandate lifecycle APIs (pause/resume/cancel), reconciliation, and operational support. Provider credentials and server endpoints must never be placed in the Android/web client.

Until those prerequisites are supplied and independently verified, the app must only provide a member-controlled weekly reminder and the existing `ff_weeklyPledges` consent/reminder record. A reminder is not a debit, does not authorize a debit, and does not mark a contribution as paid. Payment ledger entries must continue to be created only through the existing verified/manual payment workflow.
