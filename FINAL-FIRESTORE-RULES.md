# Final `firestore.rules`

```firestore
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null && request.auth.token.email_verified == true;
    }
    function myEmail() { return request.auth.token.email; }
    function userPath(email) {
      return /databases/$(database)/documents/ff_users/$(email);
    }
    function memberDirectoryPath(uid) {
      return /databases/$(database)/documents/ff_memberDirectory/$(uid);
    }
    function adminPublicProfilePath() {
      return /databases/$(database)/documents/ff_adminProfile/public;
    }
    function chatMessagePath(memberUid, messageId) {
      return /databases/$(database)/documents/ff_chats/$(memberUid)/messages/$(messageId);
    }
    function settingsPath() {
      return /databases/$(database)/documents/ff_settings/config;
    }
    function bootstrapPath() {
      return /databases/$(database)/documents/ff_settings/bootstrap;
    }
    function loanPath(loanId) {
      return /databases/$(database)/documents/ff_loans/$(loanId);
    }
    function loanLockPath(email) {
      return /databases/$(database)/documents/ff_loanLocks/$(email);
    }
    function transactionPath(transactionId) {
      return /databases/$(database)/documents/ff_transactions/$(transactionId);
    }
    function reversalLockPath(originalId) {
      return /databases/$(database)/documents/ff_reversalLocks/$(originalId);
    }
    function validReversal(data, transactionId) {
      let originalPath = transactionPath(data.reversalOf);
      let lockPath = reversalLockPath(data.reversalOf);
      return data.reversalOf is string
        && data.reason is string && data.reason.size() > 0 && data.reason.size() <= 240
        && data.weekKey is string
        && exists(originalPath)
        && get(originalPath).data.type == 'weekly'
        && get(originalPath).data.memberEmail == data.memberEmail
        && get(originalPath).data.amount == data.amount
        && existsAfter(lockPath)
        && getAfter(lockPath).data.originalTransactionId == data.reversalOf
        && getAfter(lockPath).data.reversalTransactionId == transactionId
        && existsAfter(transactionPath(transactionId))
        && getAfter(transactionPath(transactionId)).data.reversalOf == data.reversalOf;
    }
    function validContributionReversal() {
      let originalId = resource.data.transactionId;
      let lockPath = reversalLockPath(originalId);
      let reversalId = getAfter(lockPath).data.reversalTransactionId;
      let reversalPath = transactionPath(reversalId);
      return isAdmin()
        && originalId is string
        && existsAfter(lockPath)
        && getAfter(lockPath).data.originalTransactionId == originalId
        && existsAfter(reversalPath)
        && getAfter(reversalPath).data.type == 'reversal'
        && getAfter(reversalPath).data.reversalOf == originalId
        && getAfter(reversalPath).data.memberEmail == resource.data.memberEmail
        && getAfter(reversalPath).data.amount == resource.data.amount
        && getAfter(reversalPath).data.weekKey == resource.data.weekKey;
    }
    function myProfileExists() {
      return signedIn() && exists(userPath(myEmail()));
    }
    function isAdmin() {
      return myProfileExists()
        && get(userPath(myEmail())).data.uid == request.auth.uid
        && get(userPath(myEmail())).data.role == 'admin'
        && get(userPath(myEmail())).data.status == 'active';
    }
    function isActiveMember() {
      return myProfileExists()
        && get(userPath(myEmail())).data.uid == request.auth.uid
        && get(userPath(myEmail())).data.role == 'member'
        && get(userPath(myEmail())).data.status == 'active';
    }
    function isActiveUser() { return isAdmin() || isActiveMember(); }
    function paymentSettingsPath() {
      return /databases/$(database)/documents/ff_settings/payment;
    }
    function paymentClaimPath(utr) {
      return /databases/$(database)/documents/ff_payment_claims/$(utr);
    }
    function utrLockPath(lockId) {
      return /databases/$(database)/documents/ff_utrLocks/$(lockId);
    }
    function contributionPath(recordId) {
      return /databases/$(database)/documents/ff_contributions/$(recordId);
    }
    function penaltyPath(penaltyId) {
      return /databases/$(database)/documents/ff_penalties/$(penaltyId);
    }
    function weeklyReversedMarkerPath(markerId) {
      return /databases/$(database)/documents/ff_reversalLocks/$(markerId);
    }
    function validWeeklyReversalMarker(markerId, data) {
      let originalPath = transactionPath(data.originalTransactionId);
      let originalLock = reversalLockPath(data.originalTransactionId);
      let reversalPath = transactionPath(data.reversalTransactionId);
      return data.keys().hasOnly([
          'kind', 'memberId', 'weekKey', 'memberEmail', 'originalTransactionId', 'reversalTransactionId', 'createdAt'
        ])
        && data.kind == 'weeklyTarget'
        && data.memberId is string && data.weekKey is string && data.memberEmail is string
        && data.createdAt is timestamp
        && markerId == 'weekly__' + data.memberId + '__' + data.weekKey
        && exists(originalPath) && get(originalPath).data.type == 'weekly'
        && get(originalPath).data.memberId == data.memberId
        && get(originalPath).data.memberEmail == data.memberEmail
        && get(originalPath).data.weekKey == data.weekKey
        && existsAfter(originalLock)
        && getAfter(originalLock).data.originalTransactionId == data.originalTransactionId
        && getAfter(originalLock).data.reversalTransactionId == data.reversalTransactionId
        && existsAfter(reversalPath) && getAfter(reversalPath).data.type == 'reversal'
        && getAfter(reversalPath).data.reversalOf == data.originalTransactionId
        && getAfter(reversalPath).data.memberId == data.memberId
        && getAfter(reversalPath).data.memberEmail == data.memberEmail
        && getAfter(reversalPath).data.weekKey == data.weekKey;
    }
    function validUtr(utr) {
      return utr is string && utr.matches('^[0-9]{12}$');
    }
    function validChatAttachment(data, memberUid, messageId) {
      return data is map
        && data.fileName is string && data.fileName.size() > 0 && data.fileName.size() <= 160
        && data.contentType in ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
        && data.size is int && data.size > 0
        && ((data.keys().hasOnly(['fileName', 'contentType', 'size', 'kind', 'fileId'])
          && data.size <= 512000 && data.fileId == messageId
          && data.kind in ['image', 'file'])
          || (data.keys().hasOnly(['fileName', 'contentType', 'size', 'storagePath'])
          && data.size <= 1048576
          && data.contentType in ['image/jpeg', 'image/png', 'image/webp']
          && data.storagePath.matches('^ff_chat_attachments/' + memberUid + '/' + messageId + '/[A-Za-z0-9._-]+$')));
    }
    function validChatImage(data) {
      return data.keys().hasAny(['type']) && data.type == 'image'
        && data.imageData is string && data.imageData.size() > 0 && data.imageData.size() < 700000
        && data.imageData.matches('^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')
        && data.width is int && data.width > 0 && data.width <= 1280
        && data.height is int && data.height > 0 && data.height <= 1280;
    }
    function validNotificationEvent(data) {
      return data.keys().hasOnly(['type', 'title', 'body', 'route', 'recipientRole', 'recipientUid', 'sourcePath', 'sourceId', 'notified', 'createdAt'])
        && data.type is string && data.type.size() > 0 && data.type.size() <= 48
        && data.title is string && data.title.size() > 0 && data.title.size() <= 80
        && data.body is string && data.body.size() > 0 && data.body.size() <= 300
        && data.route is string && data.route.matches('^/[A-Za-z0-9/_-]*$')
        && data.recipientRole in ['admin', 'member']
        && data.recipientUid is string && data.recipientUid.size() <= 128
        && data.sourcePath is string && data.sourcePath.size() <= 240
        && data.sourceId is string && data.sourceId.size() <= 160
        && data.notified == false && data.createdAt is timestamp;
    }
    function validUpiId(upiId) {
      return upiId is string && upiId.matches('^[a-z0-9][a-z0-9._-]{1,98}@[a-z0-9][a-z0-9.-]{1,48}$');
    }
    function targetValue(data) {
      return data.purpose == 'weekly' ? data.weekKey
        : (data.purpose == 'loan' ? data.loanId : data.penaltyId);
    }
    function expectedTargetKey(data) {
      return data.purpose + '__' + targetValue(data);
    }
    function expectedTargetLockId(data) {
      return 'target__' + data.memberUid + '__' + data.purpose + '__' + targetValue(data);
    }
    function validPaymentTarget(data) {
      return (data.purpose == 'weekly'
          && data.weekKey is string && data.weekKey.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
          && data.amount == get(settingsPath()).data.WEEKLY_CONTRIBUTION
          && !exists(contributionPath(data.memberId + '__' + data.weekKey))
          && !exists(weeklyReversedMarkerPath('weekly__' + data.memberId + '__' + data.weekKey)))
        || (data.purpose == 'loan'
          && data.loanId is string && exists(loanPath(data.loanId))
          && (get(loanPath(data.loanId)).data.borrowerUid == request.auth.uid
            || get(loanPath(data.loanId)).data.borrowerEmail == myEmail())
          && get(loanPath(data.loanId)).data.status == 'active'
          && data.amount is number && data.amount > 0
          && data.amount <= (get(loanPath(data.loanId)).data.keys().hasAny(['remainingAmount'])
            ? get(loanPath(data.loanId)).data.remainingAmount : get(loanPath(data.loanId)).data.amount))
        || (data.purpose == 'penalty'
          && data.penaltyId is string && exists(penaltyPath(data.penaltyId))
          && get(penaltyPath(data.penaltyId)).data.memberEmail == myEmail()
          && get(penaltyPath(data.penaltyId)).data.status == 'due'
          && data.amount == get(penaltyPath(data.penaltyId)).data.amount);
    }
    function validPaymentClaimCreate(data, claimId) {
      let targetId = expectedTargetLockId(data);
      let targetLock = utrLockPath(targetId);
      return isActiveMember() && exists(paymentSettingsPath())
        && get(paymentSettingsPath()).data.enabled == true
        && data.memberUid == request.auth.uid && data.memberEmail == myEmail()
        && data.memberId == get(userPath(myEmail())).data.memberId
        && data.memberName == get(userPath(myEmail())).data.fullName
        && data.purpose in ['weekly', 'loan', 'penalty']
        && claimId.matches('^[A-Za-z0-9]{20}$') && validUtr(data.utr)
        && data.targetKey == expectedTargetKey(data) && data.targetLockId == targetId
        && data.amount is number && data.amount > 0
        && data.paidDate is string
        && (data.paidDate == '' || data.paidDate.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
        && data.status == 'pending' && data.createdAt is timestamp
        && data.reviewedBy == '' && data.reviewedAt == null && data.rejectReason == ''
        && validPaymentTarget(data)
        && !exists(targetLock) && existsAfter(targetLock)
        && getAfter(targetLock).data.kind == 'target'
        && getAfter(targetLock).data.claimId == claimId
        && getAfter(targetLock).data.memberUid == request.auth.uid
        && getAfter(targetLock).data.purpose == data.purpose
        && getAfter(targetLock).data.targetKey == data.targetKey;
    }
    function validPaymentLedger(claim, claimId, nextClaim) {
      let transactionId = 'upi__' + claimId;
      let ledgerPath = transactionPath(transactionId);
      let ledger = getAfter(ledgerPath).data;
      return !exists(ledgerPath) && existsAfter(ledgerPath)
        && ledger.memberEmail == claim.memberEmail && ledger.memberId == claim.memberId
        && ledger.memberName == claim.memberName && ledger.amount == claim.amount
        && ledger.method == 'upi' && ledger.utr == claim.utr && ledger.claimId == claimId
        && ledger.note.matches('^UPI UTR [0-9]{12}.*$')
        && ledger.date is string && ledger.createdBy == nextClaim.reviewedBy
        && ledger.type == (claim.purpose == 'weekly' ? 'weekly' : (claim.purpose == 'loan' ? 'repayment' : 'penalty'))
        && (claim.purpose != 'weekly' || (ledger.weekKey == claim.weekKey
          && existsAfter(contributionPath(claim.memberId + '__' + claim.weekKey))
          && !exists(contributionPath(claim.memberId + '__' + claim.weekKey))
          && getAfter(contributionPath(claim.memberId + '__' + claim.weekKey)).data.transactionId == transactionId
          && getAfter(contributionPath(claim.memberId + '__' + claim.weekKey)).data.memberEmail == claim.memberEmail
          && getAfter(contributionPath(claim.memberId + '__' + claim.weekKey)).data.amount == claim.amount))
        && (claim.purpose != 'loan' || (ledger.loanId == claim.loanId
          && exists(loanPath(claim.loanId)) && existsAfter(loanPath(claim.loanId))
          && get(loanPath(claim.loanId)).data.status == 'active'
          && (get(loanPath(claim.loanId)).data.borrowerUid == claim.memberUid || get(loanPath(claim.loanId)).data.borrowerEmail == claim.memberEmail)
          && getAfter(loanPath(claim.loanId)).data.remainingAmount == (get(loanPath(claim.loanId)).data.keys().hasAny(['remainingAmount']) ? get(loanPath(claim.loanId)).data.remainingAmount : get(loanPath(claim.loanId)).data.amount) - claim.amount
          && getAfter(loanPath(claim.loanId)).data.status == (getAfter(loanPath(claim.loanId)).data.remainingAmount == 0 ? 'closed' : 'active')))
        && (claim.purpose != 'penalty' || (ledger.deadlineKey == claim.penaltyId
          && exists(penaltyPath(claim.penaltyId)) && existsAfter(penaltyPath(claim.penaltyId))
          && get(penaltyPath(claim.penaltyId)).data.status == 'due'
          && get(penaltyPath(claim.penaltyId)).data.memberEmail == claim.memberEmail
          && get(penaltyPath(claim.penaltyId)).data.amount == claim.amount
          && getAfter(penaltyPath(claim.penaltyId)).data.status == 'paid'
          && getAfter(penaltyPath(claim.penaltyId)).data.transactionId == transactionId));
    }
    function validPaymentClaimReview(claimId, beforeClaim, nextClaim) {
      let targetLock = utrLockPath(beforeClaim.targetLockId);
      return beforeClaim.status == 'pending'
        && nextClaim.status in ['approved', 'rejected']
        && nextClaim.diff(beforeClaim).affectedKeys().hasOnly(['status', 'reviewedBy', 'reviewedAt', 'rejectReason'])
        && nextClaim.memberUid == beforeClaim.memberUid && nextClaim.memberName == beforeClaim.memberName
        && nextClaim.memberEmail == beforeClaim.memberEmail && nextClaim.memberId == beforeClaim.memberId
        && nextClaim.purpose == beforeClaim.purpose && nextClaim.weekKey == beforeClaim.weekKey
        && nextClaim.loanId == beforeClaim.loanId && nextClaim.penaltyId == beforeClaim.penaltyId
        && nextClaim.amount == beforeClaim.amount && nextClaim.utr == beforeClaim.utr
        && nextClaim.targetLockId == beforeClaim.targetLockId && nextClaim.targetKey == beforeClaim.targetKey
        && nextClaim.paidDate == beforeClaim.paidDate && nextClaim.reviewedBy == myEmail()
        && nextClaim.reviewedAt is timestamp && !existsAfter(targetLock)
        && ((nextClaim.status == 'approved' && nextClaim.rejectReason == '' && validPaymentLedger(beforeClaim, claimId, nextClaim))
          || (nextClaim.status == 'rejected' && nextClaim.rejectReason is string
            && nextClaim.rejectReason.size() > 0 && nextClaim.rejectReason.size() <= 240));
    }
    function validUpiTransaction(data, transactionId) {
      let claimPath = paymentClaimPath(data.claimId);
      return data.method == 'upi' && validUtr(data.utr)
        && data.claimId is string && data.claimId.matches('^[A-Za-z0-9]{20}$')
        && existsAfter(claimPath)
        && getAfter(claimPath).data.status == 'approved'
        && transactionId == 'upi__' + data.claimId
        && getAfter(claimPath).data.utr == data.utr
        && getAfter(claimPath).data.memberEmail == data.memberEmail
        && getAfter(claimPath).data.memberId == data.memberId
        && getAfter(claimPath).data.amount == data.amount;
    }
    function configExists() { return exists(settingsPath()); }
    function afterSettingsCount(expected) {
      return getAfter(settingsPath()).data.activeMemberCount == expected
        && getAfter(settingsPath()).data.activeMemberCount <= getAfter(settingsPath()).data.MAX_MEMBERS;
    }
    function isActiveMemberProfile(data) {
      return data.role == 'member' && data.status == 'active';
    }
    function memberCountAfter(oldData, newData) {
      let oldActive = isActiveMemberProfile(oldData);
      let newActive = isActiveMemberProfile(newData);
      let oldCount = get(settingsPath()).data.activeMemberCount;
      let expected = oldCount + (newActive ? 1 : 0) - (oldActive ? 1 : 0);
      return afterSettingsCount(expected);
    }
    function validMemberCountTransition(email) {
      let path = userPath(email);
      let beforeExists = exists(path);
      let afterExists = existsAfter(path);
      let wasActive = beforeExists && isActiveMemberProfile(get(path).data);
      let willBeActive = afterExists && isActiveMemberProfile(getAfter(path).data);
      let expected = resource.data.activeMemberCount + (willBeActive ? 1 : 0) - (wasActive ? 1 : 0);
      return wasActive != willBeActive
        && request.resource.data.activeMemberCount == expected
        && expected <= request.resource.data.MAX_MEMBERS;
    }
    function validConfig(data) {
      return data.MAX_MEMBERS is int && data.MAX_MEMBERS >= data.activeMemberCount
        && data.WEEKLY_CONTRIBUTION is int && data.WEEKLY_CONTRIBUTION > 0
        && data.MAX_LOAN is int && data.MAX_LOAN > 0
        && data.WITNESSES_REQUIRED is int && data.WITNESSES_REQUIRED > 0
        && data.REPAYMENT_DAYS is int && data.REPAYMENT_DAYS > 0
        && data.PENALTY_FIRST is int && data.PENALTY_FIRST >= 0
        && data.PENALTY_STEP is int && data.PENALTY_STEP >= 0;
    }
    function validWeeklyPledge(data) {
      return data.keys().hasOnly(['enabled', 'weekday', 'hour', 'minute', 'amount', 'acceptedAt', 'updatedAt'])
        && data.enabled is bool
        && data.weekday is int && data.weekday >= 1 && data.weekday <= 7
        && data.hour is int && data.hour >= 0 && data.hour <= 23
        && data.minute is int && data.minute >= 0 && data.minute <= 59
        && data.amount == get(settingsPath()).data.WEEKLY_CONTRIBUTION
        && data.acceptedAt is timestamp && data.updatedAt is timestamp;
    }

    function validProfilePhoto(data) {
      return !data.keys().hasAny(['photoDataUrl', 'photoUpdatedAt'])
        || (data.photoDataUrl is string && data.photoDataUrl.size() <= 45000
          && data.photoUpdatedAt is timestamp);
    }

    match /ff_settings/config {
      allow get: if signedIn();
      allow list: if false;
      allow create: if signedIn()
        && !exists(bootstrapPath())
        && existsAfter(bootstrapPath())
        && getAfter(bootstrapPath()).data.adminEmail == myEmail()
        && getAfter(settingsPath()).data.activeMemberCount == 0
        && validConfig(request.resource.data);
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'MAX_MEMBERS', 'WEEKLY_CONTRIBUTION', 'MAX_LOAN', 'WITNESSES_REQUIRED',
          'REPAYMENT_DAYS', 'PENALTY_FIRST', 'PENALTY_STEP', 'activeMemberCount', 'countChangeEmail', 'updatedAt', 'updatedBy'
        ])
        && (request.resource.data.activeMemberCount == resource.data.activeMemberCount
          || (request.resource.data.countChangeEmail is string && validMemberCountTransition(request.resource.data.countChangeEmail)))
        && validConfig(request.resource.data);
      allow delete: if false;
    }

    match /ff_settings/reminders {
      allow get: if signedIn();
      allow list: if false;
      allow create, update: if isAdmin()
        && request.resource.data.keys().hasOnly(['enabled', 'intervalHours', 'startHour', 'endHour', 'weekday', 'skipPaid', 'updatedAt'])
        && request.resource.data.enabled is bool
        && request.resource.data.intervalHours in [1, 3, 5]
        && request.resource.data.startHour == 9
        && request.resource.data.endHour == 21
        && request.resource.data.weekday == 1
        && request.resource.data.skipPaid is bool
        && request.resource.data.updatedAt is timestamp;
      allow delete: if false;
    }

    match /ff_settings/payment {
      allow get: if isActiveUser();
      allow list: if false;
      allow create: if isAdmin()
        && request.resource.data.keys().hasOnly(['enabled', 'payeeName', 'upiId', 'updatedAt', 'updatedBy'])
        && request.resource.data.enabled is bool
        && request.resource.data.payeeName is string && request.resource.data.payeeName.size() <= 80
        && request.resource.data.upiId is string && request.resource.data.upiId.size() <= 120
        && (request.resource.data.upiId == '' || validUpiId(request.resource.data.upiId))
        && (!request.resource.data.enabled || (request.resource.data.payeeName.size() > 0 && validUpiId(request.resource.data.upiId)))
        && request.resource.data.updatedAt is timestamp && request.resource.data.updatedBy == myEmail();
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['enabled', 'payeeName', 'upiId', 'updatedAt', 'updatedBy'])
        && request.resource.data.keys().hasOnly(['enabled', 'payeeName', 'upiId', 'updatedAt', 'updatedBy'])
        && request.resource.data.enabled is bool
        && request.resource.data.payeeName is string && request.resource.data.payeeName.size() <= 80
        && request.resource.data.upiId is string && request.resource.data.upiId.size() <= 120
        && (request.resource.data.upiId == '' || validUpiId(request.resource.data.upiId))
        && (!request.resource.data.enabled || (request.resource.data.payeeName.size() > 0 && validUpiId(request.resource.data.upiId)))
        && request.resource.data.updatedAt is timestamp && request.resource.data.updatedBy == myEmail();
      allow delete: if false;
    }

    match /ff_settings/bootstrap {
      allow get: if signedIn();
      allow list: if false;
      allow create: if signedIn()
        && !exists(bootstrapPath())
        && request.resource.data.adminEmail == myEmail()
        && request.resource.data.adminUid == request.auth.uid
        && existsAfter(userPath(myEmail()))
        && getAfter(userPath(myEmail())).data.role == 'admin'
        && getAfter(userPath(myEmail())).data.uid == request.auth.uid;
      allow update, delete: if false;
    }

    match /ff_users/{email} {
      allow get: if isAdmin() || (signedIn() && myEmail() == email
        && (!exists(userPath(email))
          || resource.data.uid == request.auth.uid
          || (resource.data.uid == null && resource.data.role == 'member' && resource.data.status == 'active')));
      allow list: if isAdmin();
      allow create: if (isAdmin()
          && request.resource.data.email == email
          && request.resource.data.role == 'member'
          && request.resource.data.status in ['active', 'inactive']
          && request.resource.data.uid == null
          && configExists()
          && (isActiveMemberProfile(request.resource.data)
            ? afterSettingsCount(get(settingsPath()).data.activeMemberCount + 1)
            : getAfter(settingsPath()).data.activeMemberCount == get(settingsPath()).data.activeMemberCount))
        || (signedIn()
          && myEmail() == email
          && request.resource.data.email == email
          && request.resource.data.uid == request.auth.uid
          && request.resource.data.role == 'admin'
          && request.resource.data.status == 'active'
          && !exists(bootstrapPath())
          && existsAfter(bootstrapPath())
          && getAfter(bootstrapPath()).data.adminUid == request.auth.uid);
      allow update: if isAdmin()
          && request.resource.data.email == resource.data.email
          && request.resource.data.role == resource.data.role
          && validProfilePhoto(request.resource.data)
          && memberCountAfter(resource.data, request.resource.data)
        || (signedIn()
          && myEmail() == email
          && resource.data.role == 'member'
          && resource.data.status == 'active'
          && resource.data.uid == null
          && request.resource.data.uid == request.auth.uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['uid', 'claimedAt']))
        || (isActiveMember()
          && myEmail() == email
          && resource.data.uid == request.auth.uid
          && request.resource.data.uid == request.auth.uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['photoDataUrl', 'photoUpdatedAt'])
          && validProfilePhoto(request.resource.data))
        || (isActiveUser()
          && myEmail() == email && resource.data.uid == request.auth.uid
          && request.resource.data.uid == request.auth.uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['fcmToken', 'fcmTokenUpdatedAt'])
          && request.resource.data.fcmToken is string && request.resource.data.fcmToken.size() > 0
          && request.resource.data.fcmToken.size() <= 500
          && request.resource.data.fcmTokenUpdatedAt is timestamp);
      allow delete: if false;
    }

    match /ff_memberDirectory/{uid} {
      allow get, list: if isAdmin() || isActiveMember();
      allow create: if (isAdmin()
          && request.resource.data.keys().hasOnly(['displayName', 'status'])
          && request.resource.data.displayName is string
          && request.resource.data.status in ['active', 'inactive'])
        || (signedIn() && request.auth.uid == uid
          && existsAfter(userPath(myEmail()))
          && getAfter(userPath(myEmail())).data.uid == request.auth.uid
          && getAfter(userPath(myEmail())).data.role == 'member'
          && getAfter(userPath(myEmail())).data.status == 'active'
          && request.resource.data.keys().hasOnly(['displayName', 'status'])
          && request.resource.data.displayName is string
          && request.resource.data.status == 'active');
      allow update: if isAdmin()
        && request.resource.data.keys().hasOnly(['displayName', 'status'])
        && request.resource.data.displayName is string
        && request.resource.data.status in ['active', 'inactive'];
      allow delete: if isAdmin();
    }

    match /ff_adminProfile/public {
      allow get: if isAdmin() || isActiveMember();
      allow list: if false;
      allow create: if (isAdmin() || (signedIn() && !exists(bootstrapPath())
          && existsAfter(bootstrapPath()) && getAfter(bootstrapPath()).data.adminUid == request.auth.uid))
        && request.resource.data.keys().hasOnly(['displayName', 'photoDataUrl', 'photoUpdatedAt'])
        && request.resource.data.displayName is string
        && request.resource.data.photoDataUrl is string && request.resource.data.photoDataUrl.size() <= 45000
        && request.resource.data.photoUpdatedAt is timestamp;
      allow update: if isAdmin()
        && request.resource.data.keys().hasOnly(['displayName', 'photoDataUrl', 'photoUpdatedAt'])
        && request.resource.data.displayName is string
        && request.resource.data.photoDataUrl is string && request.resource.data.photoDataUrl.size() <= 45000
        && request.resource.data.photoUpdatedAt is timestamp;
      allow delete: if false;
    }

    match /ff_chats/{memberUid} {
      allow get, list: if isAdmin() || (isActiveMember() && request.auth.uid == memberUid);
      allow create: if request.resource.data.keys().hasOnly([
          'memberUid', 'memberName', 'lastMessage', 'lastAt', 'adminUnread', 'memberUnread'
        ])
        && request.resource.data.memberUid == memberUid
        && request.resource.data.memberName is string
        && request.resource.data.lastMessage == ''
        && request.resource.data.lastAt is timestamp
        && request.resource.data.adminUnread == 0
        && request.resource.data.memberUnread == 0
        && (isAdmin() || (isActiveMember() && request.auth.uid == memberUid
          && request.resource.data.memberName == get(userPath(myEmail())).data.fullName));
      allow update: if request.resource.data.keys().hasOnly([
          'memberUid', 'memberName', 'lastMessage', 'lastAt', 'lastMessageId', 'adminUnread', 'memberUnread'
        ])
        && request.resource.data.memberUid == memberUid
        && request.resource.data.memberName == resource.data.memberName
        && ((isAdmin() && (
            (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastMessage', 'lastAt', 'lastMessageId', 'memberUnread', 'adminUnread'])
              && request.resource.data.lastMessage is string && request.resource.data.lastMessage.size() > 0
              && request.resource.data.lastMessage.size() <= 1000 && request.resource.data.lastAt is timestamp
              && request.resource.data.lastMessageId is string
              && request.resource.data.memberUnread == resource.data.memberUnread + 1
              && request.resource.data.adminUnread == 0
              && !exists(chatMessagePath(memberUid, request.resource.data.lastMessageId))
              && existsAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId))
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.senderUid == request.auth.uid
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.senderRole == 'admin'
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.text == request.resource.data.lastMessage)
            || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['adminUnread'])
              && request.resource.data.adminUnread == 0)))
          || (isActiveMember() && request.auth.uid == memberUid && (
            (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastMessage', 'lastAt', 'lastMessageId', 'adminUnread', 'memberUnread'])
              && request.resource.data.lastMessage is string && request.resource.data.lastMessage.size() > 0
              && request.resource.data.lastMessage.size() <= 1000 && request.resource.data.lastAt is timestamp
              && request.resource.data.lastMessageId is string
              && request.resource.data.adminUnread == resource.data.adminUnread + 1
              && request.resource.data.memberUnread == 0
              && !exists(chatMessagePath(memberUid, request.resource.data.lastMessageId))
              && existsAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId))
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.senderUid == request.auth.uid
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.senderRole == 'member'
              && getAfter(chatMessagePath(memberUid, request.resource.data.lastMessageId)).data.text == request.resource.data.lastMessage)
            || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['memberUnread'])
              && request.resource.data.memberUnread == 0))));
      allow delete: if false;

      match /files/{fileId} {
        allow get: if isAdmin() || (isActiveMember() && request.auth.uid == memberUid);
        allow list: if false;
        allow create: if (isAdmin() || (isActiveMember() && request.auth.uid == memberUid))
          && request.resource.data.keys().hasOnly(['dataUrl', 'contentType', 'size', 'fileName', 'createdAt'])
          && request.resource.data.dataUrl is string
          && request.resource.data.dataUrl.size() <= 700000
          && request.resource.data.dataUrl.matches('^data:(image/jpeg|image/png|application/pdf|text/plain|application/msword|application/vnd.openxmlformats-officedocument.wordprocessingml.document);base64,[A-Za-z0-9+/=]+$')
          && request.resource.data.contentType in ['image/jpeg', 'image/png', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
          && request.resource.data.size is int && request.resource.data.size > 0 && request.resource.data.size <= 512000
          && request.resource.data.fileName is string && request.resource.data.fileName.size() <= 160
          && request.resource.data.createdAt is timestamp
          && existsAfter(chatMessagePath(memberUid, fileId))
          && getAfter(chatMessagePath(memberUid, fileId)).data.attachment.fileId == fileId;
        allow update, delete: if false;
      }

      match /messages/{messageId} {
        allow read: if isAdmin() || (isActiveMember() && request.auth.uid == memberUid);
        allow create: if (isAdmin() || (isActiveMember() && request.auth.uid == memberUid))
          && request.resource.data.keys().hasOnly(['senderUid', 'senderRole', 'text', 'createdAt', 'attachment', 'type', 'imageData', 'width', 'height'])
          && request.resource.data.senderUid == request.auth.uid
          && request.resource.data.senderRole == (isAdmin() ? 'admin' : 'member')
          && request.resource.data.text is string
          && request.resource.data.text.size() > 0
          && request.resource.data.text.size() <= 1000
          && request.resource.data.createdAt is timestamp
          && (validChatImage(request.resource.data)
            ? request.resource.data.keys().hasAll(['type', 'imageData', 'width', 'height'])
              && !request.resource.data.keys().hasAny(['attachment'])
            : !request.resource.data.keys().hasAny(['type', 'imageData', 'width', 'height'])
              && (!request.resource.data.keys().hasAny(['attachment']) || validChatAttachment(request.resource.data.attachment, memberUid, messageId)))
          && existsAfter(/databases/$(database)/documents/ff_chats/$(memberUid))
          && getAfter(/databases/$(database)/documents/ff_chats/$(memberUid)).data.lastMessageId == messageId
          && getAfter(/databases/$(database)/documents/ff_chats/$(memberUid)).data.lastMessage == request.resource.data.text;
        allow update, delete: if false;
      }
    }

    match /ff_memberIndex/{entryId} {
      // Login and invited-account activation must resolve the email before Firebase Auth signs in.
      // Exact-document reads only; collection listing remains disabled below.
      allow get: if true;
      allow list: if false;
      allow create, update, delete: if isAdmin()
        || (signedIn() && !exists(bootstrapPath())
          && getAfter(bootstrapPath()).data.adminUid == request.auth.uid);
    }

    match /ff_loanLocks/{lockId} {
      allow get: if isAdmin() || (isActiveMember() && (
        lockId == request.auth.uid
        || (resource.data.keys().hasAny(['borrowerUid']) && resource.data.borrowerUid == request.auth.uid)
        || (resource.data.keys().hasAny(['witnessUids']) && resource.data.witnessUids.hasAny([request.auth.uid]))
        || lockId == myEmail()
        || (resource.data.keys().hasAny(['witnessEmails']) && resource.data.witnessEmails.hasAny([myEmail()]))));
      allow list: if isAdmin();
      allow create: if (isActiveMember()
          && lockId == request.auth.uid
          && request.resource.data.borrowerUid == request.auth.uid
          && request.resource.data.status == 'pending'
          && request.resource.data.keys().hasOnly(['borrowerUid', 'loanId', 'witnessUids', 'status', 'createdAt'])
          && existsAfter(loanPath(request.resource.data.loanId))
          && getAfter(loanPath(request.resource.data.loanId)).data.borrowerUid == request.auth.uid
          && getAfter(loanPath(request.resource.data.loanId)).data.status == 'pending_witnesses'
          && request.resource.data.witnessUids == getAfter(loanPath(request.resource.data.loanId)).data.witnessUids)
        || (isActiveMember()
          && lockId == myEmail()
          && request.resource.data.borrowerEmail == myEmail()
          && request.resource.data.status == 'pending'
          && existsAfter(loanPath(request.resource.data.loanId))
          && getAfter(loanPath(request.resource.data.loanId)).data.borrowerEmail == myEmail()
          && getAfter(loanPath(request.resource.data.loanId)).data.status == 'pending_witnesses'
          && request.resource.data.witnessEmails == getAfter(loanPath(request.resource.data.loanId)).data.witnessEmails);
      allow update: if false;
      allow delete: if isAdmin()
        || (isActiveMember()
          && exists(loanPath(resource.data.loanId))
          && get(loanPath(resource.data.loanId)).data.status == 'pending_witnesses'
          && ((get(loanPath(resource.data.loanId)).data.keys().hasAny(['witnessUids'])
              && get(loanPath(resource.data.loanId)).data.witnessUids.hasAny([request.auth.uid])
              && getAfter(loanPath(resource.data.loanId)).data.witnessDecisions[request.auth.uid] == 'rejected')
            || (get(loanPath(resource.data.loanId)).data.keys().hasAny(['witnessEmails'])
              && get(loanPath(resource.data.loanId)).data.witnessEmails.hasAny([myEmail()])
              && getAfter(loanPath(resource.data.loanId)).data.witnessDecisions[myEmail()] == 'rejected')));
    }

    match /ff_contributions/{recordId} {
      allow read: if isAdmin() || (isActiveMember() && resource.data.memberEmail == myEmail());
      allow create: if isAdmin()
        && request.resource.data.amount == get(settingsPath()).data.WEEKLY_CONTRIBUTION
        && request.resource.data.memberEmail is string
        && request.resource.data.weekKey is string;
      allow update: if false;
      allow delete: if validContributionReversal();
    }

    match /ff_transactions/{transactionId} {
      allow read: if isAdmin() || (isActiveMember() && resource.data.memberEmail == myEmail());
      allow create: if isAdmin()
        && request.resource.data.amount is number
        && request.resource.data.amount > 0
        && request.resource.data.type in ['weekly', 'repayment', 'penalty', 'loan_given', 'reversal']
        && (request.resource.data.type != 'weekly'
          || request.resource.data.amount == get(settingsPath()).data.WEEKLY_CONTRIBUTION)
        && (request.resource.data.keys().hasAny(['method'])
          ? (request.resource.data.method == 'upi'
            && request.resource.data.keys().hasAny(['utr'])
            && validUpiTransaction(request.resource.data, transactionId))
          : !request.resource.data.keys().hasAny(['utr']))
        && (request.resource.data.type != 'reversal'
          || validReversal(request.resource.data, transactionId));
      allow update, delete: if false;
    }

    match /ff_reversalLocks/{originalId} {
      allow get: if isAdmin();
      allow list: if false;
      allow create: if (isAdmin()
          && !exists(reversalLockPath(originalId))
          && request.resource.data.keys().hasOnly([
            'originalTransactionId', 'reversalTransactionId', 'memberEmail', 'weekKey', 'amount', 'createdAt'
          ])
          && request.resource.data.originalTransactionId == originalId
          && exists(transactionPath(originalId))
          && get(transactionPath(originalId)).data.type == 'weekly'
          && request.resource.data.memberEmail == get(transactionPath(originalId)).data.memberEmail
          && request.resource.data.amount == get(transactionPath(originalId)).data.amount
          && request.resource.data.weekKey is string
          && existsAfter(transactionPath(request.resource.data.reversalTransactionId))
          && getAfter(transactionPath(request.resource.data.reversalTransactionId)).data.type == 'reversal'
          && getAfter(transactionPath(request.resource.data.reversalTransactionId)).data.reversalOf == originalId
          && getAfter(transactionPath(request.resource.data.reversalTransactionId)).data.memberEmail == request.resource.data.memberEmail
          && getAfter(transactionPath(request.resource.data.reversalTransactionId)).data.amount == request.resource.data.amount
          && getAfter(transactionPath(request.resource.data.reversalTransactionId)).data.weekKey == request.resource.data.weekKey)
        || (isAdmin() && !exists(reversalLockPath(originalId))
          && validWeeklyReversalMarker(originalId, request.resource.data));
      allow update, delete: if false;
    }

    match /ff_weeklyPledges/{uid} {
      allow get: if isAdmin() || (isActiveMember() && request.auth.uid == uid);
      allow list: if isAdmin();
      allow create: if isActiveMember() && request.auth.uid == uid
        && validWeeklyPledge(request.resource.data);
      allow update: if isActiveMember() && request.auth.uid == uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'enabled', 'weekday', 'hour', 'minute', 'amount', 'updatedAt'
        ])
        && request.resource.data.acceptedAt == resource.data.acceptedAt
        && validWeeklyPledge(request.resource.data);
      allow delete: if false;
    }

    match /ff_payment_claims/{claimId} {
      allow get, list: if isAdmin()
        || (isActiveMember() && resource.data.memberUid == request.auth.uid);
      allow create: if request.resource.data.keys().hasOnly([
          'memberUid', 'memberName', 'memberEmail', 'memberId', 'purpose', 'weekKey', 'loanId', 'penaltyId',
          'targetKey', 'targetLockId', 'amount', 'utr', 'paidDate', 'status', 'createdAt',
          'reviewedBy', 'reviewedAt', 'rejectReason'
        ])
        && validPaymentClaimCreate(request.resource.data, claimId);
      allow update: if isAdmin()
        && request.resource.data.keys().hasOnly([
          'memberUid', 'memberName', 'memberEmail', 'memberId', 'purpose', 'weekKey', 'loanId', 'penaltyId',
          'targetKey', 'targetLockId', 'amount', 'utr', 'paidDate', 'status', 'createdAt',
          'reviewedBy', 'reviewedAt', 'rejectReason'
        ])
        && validPaymentClaimReview(claimId, resource.data, request.resource.data);
      allow delete: if false;
    }

    match /ff_utrLocks/{lockId} {
      allow get, list: if isAdmin();
      allow create: if request.resource.data.keys().hasOnly([
          'kind', 'claimId', 'memberUid', 'targetLockId', 'purpose', 'targetKey', 'utr', 'createdAt'
        ])
        && ((isActiveMember() && request.resource.data.kind == 'utr'
            && lockId == request.resource.data.claimId && validUtr(lockId)
            && request.resource.data.memberUid == request.auth.uid
            && request.resource.data.createdAt is timestamp
            && existsAfter(paymentClaimPath(lockId))
            && getAfter(paymentClaimPath(lockId)).data.status == 'pending'
            && getAfter(paymentClaimPath(lockId)).data.memberUid == request.auth.uid
            && getAfter(paymentClaimPath(lockId)).data.utr == lockId
            && getAfter(paymentClaimPath(lockId)).data.targetLockId == request.resource.data.targetLockId)
          || (isActiveMember() && request.resource.data.kind == 'target'
            && request.resource.data.createdAt is timestamp
            && request.resource.data.memberUid == request.auth.uid
            && existsAfter(paymentClaimPath(request.resource.data.claimId))
            && getAfter(paymentClaimPath(request.resource.data.claimId)).data.status == 'pending'
            && getAfter(paymentClaimPath(request.resource.data.claimId)).data.memberUid == request.auth.uid
            && getAfter(paymentClaimPath(request.resource.data.claimId)).data.utr == request.resource.data.utr
            && getAfter(paymentClaimPath(request.resource.data.claimId)).data.targetLockId == lockId
            && lockId == expectedTargetLockId(getAfter(paymentClaimPath(request.resource.data.claimId)).data)
            && request.resource.data.purpose == getAfter(paymentClaimPath(request.resource.data.claimId)).data.purpose
            && request.resource.data.targetKey == getAfter(paymentClaimPath(request.resource.data.claimId)).data.targetKey)
          );
      allow update: if false;
      allow delete: if isAdmin()
        && ((resource.data.kind == 'utr'
            && existsAfter(paymentClaimPath(resource.data.claimId))
            && getAfter(paymentClaimPath(resource.data.claimId)).data.status == 'rejected')
          || (resource.data.kind == 'target'
            && existsAfter(paymentClaimPath(resource.data.claimId))
            && getAfter(paymentClaimPath(resource.data.claimId)).data.status in ['approved', 'rejected']));
    }

    match /ff_loans/{loanId} {
      allow read: if isAdmin()
        || (isActiveMember() && (
          (resource.data.keys().hasAny(['borrowerUid']) && resource.data.borrowerUid == request.auth.uid)
          || (resource.data.keys().hasAny(['witnessUids']) && resource.data.witnessUids.hasAny([request.auth.uid]))
          || (resource.data.keys().hasAny(['borrowerEmail']) && resource.data.borrowerEmail == myEmail())
          || (resource.data.keys().hasAny(['witnessEmails']) && resource.data.witnessEmails.hasAny([myEmail()]))));
      allow create: if (isActiveMember()
          && request.resource.data.keys().hasOnly([
            'borrowerUid', 'borrowerDisplayName', 'amount', 'reason', 'settingsSnapshot',
            'status', 'witnesses', 'witnessUids', 'witnessDecisions', 'requestedAt'
          ])
          && request.resource.data.borrowerUid == request.auth.uid
          && request.resource.data.borrowerDisplayName is string
          && request.resource.data.amount is number
          && request.resource.data.amount > 0
          && request.resource.data.amount <= get(settingsPath()).data.MAX_LOAN
          && request.resource.data.status == 'pending_witnesses'
          && request.resource.data.witnessUids is list
          && request.resource.data.witnessUids.size() == get(settingsPath()).data.WITNESSES_REQUIRED
          && request.resource.data.witnessUids.toSet().size() == request.resource.data.witnessUids.size()
          && !request.resource.data.witnessUids.hasAny([request.auth.uid])
          && request.resource.data.witnesses is list
          && request.resource.data.witnesses.size() == request.resource.data.witnessUids.size()
          && request.resource.data.witnessDecisions is map
          && existsAfter(loanLockPath(request.auth.uid))
          && getAfter(loanLockPath(request.auth.uid)).data.loanId == loanId)
        || (isActiveMember()
          && request.resource.data.borrowerEmail == myEmail()
          && request.resource.data.borrowerId == get(userPath(myEmail())).data.memberId
          && request.resource.data.amount is number
          && request.resource.data.amount > 0
          && request.resource.data.amount <= get(settingsPath()).data.MAX_LOAN
          && request.resource.data.status == 'pending_witnesses'
          && request.resource.data.witnessEmails is list
          && request.resource.data.witnessEmails.size() == get(settingsPath()).data.WITNESSES_REQUIRED
          && request.resource.data.witnessEmails.toSet().size() == request.resource.data.witnessEmails.size()
          && !request.resource.data.witnessEmails.hasAny([myEmail()])
          && request.resource.data.witnessDecisions is map
          && existsAfter(loanLockPath(myEmail()))
          && getAfter(loanLockPath(myEmail())).data.loanId == loanId);
      allow update: if isAdmin()
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
            'status', 'fundedAt', 'dueAt', 'repaymentDays', 'remainingAmount', 'closedAt'
          ])
        || (isActiveMember()
          && ((resource.data.keys().hasAny(['witnessUids'])
              && resource.data.witnessUids.hasAny([request.auth.uid])
              && resource.data.witnessDecisions[request.auth.uid] == 'pending')
            || (resource.data.keys().hasAny(['witnessEmails'])
              && resource.data.witnessEmails.hasAny([myEmail()])
              && resource.data.witnessDecisions[myEmail()] == 'pending'))
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['witnessDecisions'])
          && request.resource.data.witnessDecisions.diff(resource.data.witnessDecisions).affectedKeys().hasOnly(
            resource.data.keys().hasAny(['witnessUids']) ? [request.auth.uid] : [myEmail()])
          && request.resource.data.witnessDecisions[resource.data.keys().hasAny(['witnessUids']) ? request.auth.uid : myEmail()] in ['approved', 'rejected']);
      allow delete: if false;
    }

    match /ff_penalties/{penaltyId} {
      allow read: if isAdmin() || (isActiveMember() && resource.data.memberEmail == myEmail());
      allow create: if isAdmin()
        && request.resource.data.amount is number
        && request.resource.data.amount >= 0
        && request.resource.data.deadlineKey == penaltyId
        && request.resource.data.status == 'due';
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'paidAt', 'transactionId'])
        && resource.data.status == 'due'
        && request.resource.data.status == 'paid';
      allow delete: if false;
    }

    match /ff_helpRequests/{requestId} {
      allow get, list: if isAdmin()
        || (isActiveMember() && resource.data.memberUid == request.auth.uid);
      allow create: if isActiveMember()
        && request.resource.data.keys().hasAll([
          'memberUid', 'memberName', 'topic', 'reason', 'status', 'attachmentCount', 'createdAt', 'resolvedAt', 'resolvedBy'
        ])
        && request.resource.data.keys().hasOnly([
          'memberUid', 'memberName', 'topic', 'reason', 'status', 'attachmentCount', 'createdAt', 'resolvedAt', 'resolvedBy'
        ])
        && request.resource.data.memberUid == request.auth.uid
        && request.resource.data.memberName is string && request.resource.data.memberName.size() > 0
        && request.resource.data.memberName.size() <= 100
        && request.resource.data.memberName == get(userPath(myEmail())).data.fullName
        && request.resource.data.topic in ['paymentNotPaid', 'withdrawalPending', 'withdrawalFailed', 'loanNotApproved', 'others']
        && request.resource.data.reason is string
        && request.resource.data.reason.size() >= 10 && request.resource.data.reason.size() <= 1000
        && request.resource.data.status == 'open'
        && request.resource.data.attachmentCount is int
        && request.resource.data.attachmentCount >= 0 && request.resource.data.attachmentCount <= 4
        && request.resource.data.createdAt is timestamp
        && request.resource.data.resolvedAt == null
        && request.resource.data.resolvedBy == '';
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'resolvedAt', 'resolvedBy'])
        && resource.data.status == 'open'
        && request.resource.data.status == 'resolved'
        && request.resource.data.resolvedAt is timestamp
        && request.resource.data.resolvedBy == myEmail();
      allow delete: if false;

      match /files/{fileId} {
        allow get, list: if isAdmin()
          || (isActiveMember()
            && get(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.memberUid == request.auth.uid);
        allow create: if isActiveMember()
          && fileId.matches('^[0-3]$')
          && !exists(/databases/$(database)/documents/ff_helpRequests/$(requestId)/files/$(fileId))
          && existsAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId))
          && getAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.memberUid == request.auth.uid
          && ((fileId == '0' && getAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.attachmentCount >= 1)
            || (fileId == '1' && getAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.attachmentCount >= 2)
            || (fileId == '2' && getAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.attachmentCount >= 3)
            || (fileId == '3' && getAfter(/databases/$(database)/documents/ff_helpRequests/$(requestId)).data.attachmentCount >= 4))
          && request.resource.data.keys().hasAll(['name', 'mimeType', 'size', 'dataUrl'])
          && request.resource.data.keys().hasOnly(['name', 'mimeType', 'size', 'dataUrl'])
          && request.resource.data.name is string && request.resource.data.name.size() > 0
          && request.resource.data.name.size() <= 160
          && request.resource.data.mimeType in ['image/jpeg', 'image/png', 'application/pdf']
          && request.resource.data.size is int && request.resource.data.size > 0
          && request.resource.data.size < 512000
          && request.resource.data.dataUrl is string && request.resource.data.dataUrl.size() < 700000
          && ((request.resource.data.mimeType == 'image/jpeg' && request.resource.data.dataUrl.matches('^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'))
            || (request.resource.data.mimeType == 'image/png' && request.resource.data.dataUrl.matches('^data:image/png;base64,[A-Za-z0-9+/=]+$'))
            || (request.resource.data.mimeType == 'application/pdf' && request.resource.data.dataUrl.matches('^data:application/pdf;base64,[A-Za-z0-9+/=]+$')));
        allow update, delete: if false;
      }
    }

    match /ff_notifications/{notificationId} {
      allow read: if isAdmin() || (isActiveMember() && resource.data.memberEmail == myEmail());
      allow create: if isAdmin();
      allow update, delete: if false;
    }

    match /ff_notificationEvents/{eventId} {
      allow get, list: if isAdmin() || (isActiveMember() && resource.data.recipientUid == request.auth.uid);
      allow create: if validNotificationEvent(request.resource.data)
        && ((isActiveMember()
          && request.resource.data.recipientRole == 'admin'
          && request.resource.data.recipientUid == ''
          && ((request.resource.data.type == 'claim_submitted'
              && request.resource.data.sourcePath == 'ff_payment_claims/' + request.resource.data.sourceId
              && existsAfter(paymentClaimPath(request.resource.data.sourceId))
              && getAfter(paymentClaimPath(request.resource.data.sourceId)).data.memberUid == request.auth.uid
              && getAfter(paymentClaimPath(request.resource.data.sourceId)).data.status == 'pending')
            || (request.resource.data.type == 'help_request_created'
              && request.resource.data.sourcePath == 'ff_helpRequests/' + request.resource.data.sourceId
              && existsAfter(/databases/$(database)/documents/ff_helpRequests/$(request.resource.data.sourceId))
              && getAfter(/databases/$(database)/documents/ff_helpRequests/$(request.resource.data.sourceId)).data.memberUid == request.auth.uid)
            || (request.resource.data.type == 'chat_message'
              && request.resource.data.sourcePath == 'ff_chats/' + request.auth.uid + '/messages/' + request.resource.data.sourceId
              && existsAfter(chatMessagePath(request.auth.uid, request.resource.data.sourceId))
              && getAfter(chatMessagePath(request.auth.uid, request.resource.data.sourceId)).data.senderUid == request.auth.uid
              && getAfter(chatMessagePath(request.auth.uid, request.resource.data.sourceId)).data.senderRole == 'member')))
        || (isAdmin()
          && request.resource.data.recipientRole == 'member'
          && request.resource.data.recipientUid is string && request.resource.data.recipientUid.size() > 0
          && ((request.resource.data.type in ['claim_approved', 'claim_rejected']
              && request.resource.data.sourcePath == 'ff_payment_claims/' + request.resource.data.sourceId
              && existsAfter(paymentClaimPath(request.resource.data.sourceId))
              && getAfter(paymentClaimPath(request.resource.data.sourceId)).data.memberUid == request.resource.data.recipientUid
              && getAfter(paymentClaimPath(request.resource.data.sourceId)).data.status == (request.resource.data.type == 'claim_approved' ? 'approved' : 'rejected'))
            || (request.resource.data.type == 'chat_message'
              && request.resource.data.sourcePath == 'ff_chats/' + request.resource.data.recipientUid + '/messages/' + request.resource.data.sourceId
              && existsAfter(chatMessagePath(request.resource.data.recipientUid, request.resource.data.sourceId))
              && getAfter(chatMessagePath(request.resource.data.recipientUid, request.resource.data.sourceId)).data.senderUid == request.auth.uid
              && getAfter(chatMessagePath(request.resource.data.recipientUid, request.resource.data.sourceId)).data.senderRole == 'admin')
            || (request.resource.data.type == 'penalty_recorded'
              && request.resource.data.sourcePath == 'ff_penalties/' + request.resource.data.sourceId
              && existsAfter(penaltyPath(request.resource.data.sourceId))
              && getAfter(penaltyPath(request.resource.data.sourceId)).data.memberUid == request.resource.data.recipientUid)))
        || (isActiveMember()
          && request.resource.data.recipientRole == 'member'
          && request.resource.data.recipientUid is string && request.resource.data.recipientUid.size() > 0
          && request.resource.data.type in ['loan_approved', 'loan_rejected']
          && request.resource.data.sourcePath == 'ff_loans/' + request.resource.data.sourceId
          && existsAfter(loanPath(request.resource.data.sourceId))
          && getAfter(loanPath(request.resource.data.sourceId)).data.borrowerUid == request.resource.data.recipientUid
          && (getAfter(loanPath(request.resource.data.sourceId)).data.witnessUids.hasAny([request.auth.uid])
            || getAfter(loanPath(request.resource.data.sourceId)).data.witnessEmails.hasAny([myEmail()]))));
      allow update, delete: if false;
    }
    match /ff_admin_notifications/{notificationId} {
      allow get, list: if isAdmin();
      allow create: if isActiveMember()
        && request.resource.data.keys().hasOnly(['title', 'body', 'type', 'claimId', 'isRead', 'createdAt'])
        && request.resource.data.title == 'Payment Claim Review'
        && request.resource.data.body is string && request.resource.data.body.size() > 0
        && request.resource.data.body.size() <= 300
        && request.resource.data.type == 'payment_claim_review'
        && request.resource.data.claimId is string
        && request.resource.data.claimId.matches('^[A-Za-z0-9]{20}$')
        && existsAfter(paymentClaimPath(request.resource.data.claimId))
        && getAfter(paymentClaimPath(request.resource.data.claimId)).data.memberUid == request.auth.uid
        && getAfter(paymentClaimPath(request.resource.data.claimId)).data.status == 'pending'
        && request.resource.data.isRead == false
        && request.resource.data.createdAt is timestamp;
      allow update: if isAdmin()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['isRead'])
        && request.resource.data.isRead is bool;
      allow delete: if isAdmin();
    }

    match /ff_auditLog/{auditId} {
      allow read: if isAdmin();
      allow create: if isAdmin()
        || (signedIn() && !exists(bootstrapPath()) && getAfter(bootstrapPath()).data.adminUid == request.auth.uid);
      allow update, delete: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```
