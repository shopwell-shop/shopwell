<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Doctrine\RetryableTransaction;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\Hasher;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * Locks authoritative transfer inputs and persists private payout evidence separately from the approval form.
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\System\Payment\Transfer\PaymentTransferApprovalRequestServiceTest
 */
#[Package('framework')]
class PaymentTransferApprovalRequestStore
{
    /**
     * @var array<string, true>
     */
    private array $activeSubmissions = [];

    /**
     * @param EntityRepository<PaymentTransferApprovalRequestCollection> $requests
     */
    public function __construct(
        private readonly Connection $connection,
        private readonly EntityRepository $requests,
    ) {
    }

    /**
     * @template T
     *
     * @param \Closure(): T $submit
     *
     * @return T
     */
    public function transactional(string $transferId, \Closure $submit): mixed
    {
        if (isset($this->activeSubmissions[$transferId])) {
            throw PaymentTransferApprovalException::blocked('submission_in_progress');
        }
        $this->activeSubmissions[$transferId] = true;
        try {
            return RetryableTransaction::transactional($this->connection, function () use ($transferId, $submit): mixed {
                $this->lockTransfer($transferId);

                return $submit();
            });
        } finally {
            unset($this->activeSubmissions[$transferId]);
        }
    }

    public function lockTransfer(string $transferId): void
    {
        if ($this->connection->fetchOne('SELECT id FROM payment_transfer WHERE id = :id FOR UPDATE', ['id' => Uuid::fromHexToBytes($transferId)]) === false) {
            throw PaymentTransferApprovalException::blocked('missing_transfer');
        }
    }

    /**
     * Read the approval under the transfer lock. An outcome is present only after delivery.
     *
     * @return array{requestId: string, initiatorId: string, revision: string, status: ApprovalInstanceStatus, outcome: ApprovalOutcome|null}|null
     */
    public function getApproval(string $transferId): ?array
    {
        $row = $this->connection->fetchAssociative(
            'SELECT evidence.request_id, request.initiator_id, request.business_revision, instance.status, result.outcome FROM payment_transfer_approval_request evidence
             INNER JOIN approval_flow_request request ON request.id = evidence.request_id
             INNER JOIN approval_flow_instance instance ON instance.id = request.instance_id
             LEFT JOIN payment_transfer_approval_result result ON result.id = evidence.id AND result.request_id = evidence.request_id
             WHERE evidence.id = :id LOCK IN SHARE MODE',
            ['id' => Uuid::fromHexToBytes($transferId)],
        );
        if ($row === false) {
            return null;
        }

        return [
            'requestId' => Uuid::fromBytesToHex($row['request_id']),
            'initiatorId' => Uuid::fromBytesToHex($row['initiator_id']),
            'revision' => $row['business_revision'],
            'status' => ApprovalInstanceStatus::from($row['status']),
            'outcome' => $row['outcome'] === null ? null : ApprovalOutcome::from($row['outcome']),
        ];
    }

    /**
     * @return array{initiatorId: string, transferNo: string}|null
     */
    public function findPayoutApplicant(string $transferId): ?array
    {
        $row = $this->connection->fetchAssociative(
            'SELECT r.initiator_id, t.transfer_no
             FROM payment_transfer t
             INNER JOIN payment_transfer_approval_request a ON a.id = t.id
             INNER JOIN approval_flow_request r ON r.id = a.request_id
             INNER JOIN `user` u ON u.id = r.initiator_id
             WHERE t.id = :id AND t.submit_attempts > 0 LOCK IN SHARE MODE',
            ['id' => Uuid::fromHexToBytes($transferId)],
        );

        return $row === false ? null : ['initiatorId' => Uuid::fromBytesToHex($row['initiator_id']), 'transferNo' => $row['transfer_no']];
    }

    /**
     * @return array{id: string, transferNo: string}|null
     */
    public function previousTransfer(string $transferId, Context $context): ?array
    {
        return $this->requests->search(new Criteria([$transferId]), $context)->first()?->snapshot['previousTransfer'] ?? null;
    }

    /**
     * @return array<string, string> Transfer numbers keyed by transfer ID, newest first.
     */
    public function reapplicationNumbers(string $transferId): array
    {
        return $this->connection->fetchAllKeyValue(
            'SELECT LOWER(HEX(t.id)), t.transfer_no
             FROM payment_transfer_approval_request evidence
             INNER JOIN payment_transfer t ON t.id = evidence.id
             WHERE evidence.previous_transfer_id = :id
             ORDER BY evidence.created_at DESC, evidence.id DESC',
            ['id' => Uuid::fromHexToBytes($transferId)],
        );
    }

    /**
     * @return array{state: string, submitAttempts: int, paymentAccountLabel: string, snapshot: array<string, mixed>}
     */
    public function snapshot(string $transferId, bool $requirePayoutEligibility): array
    {
        // Current reads are necessary even when the caller entered with an older repeatable-read snapshot.
        $transfer = $this->connection->fetchAssociative(
            'SELECT t.*, s.technical_name AS state FROM payment_transfer t
             INNER JOIN state_machine_state s ON s.id = t.status_id WHERE t.id = :id FOR UPDATE',
            ['id' => Uuid::fromHexToBytes($transferId)],
        );
        if ($transfer === false) {
            throw PaymentTransferApprovalException::blocked('missing_transfer');
        }
        $recipient = $this->connection->fetchAssociative(
            'SELECT * FROM payment_transfer_recipient WHERE id = :id AND payment_app_id = :app FOR UPDATE',
            ['id' => $transfer['recipient_id'], 'app' => $transfer['payment_app_id']],
        );
        if ($recipient === false || $recipient['provider'] !== $transfer['provider'] || ($requirePayoutEligibility && !(bool) $recipient['payout_enabled'])) {
            throw PaymentTransferApprovalException::blocked('recipient_unavailable');
        }
        $account = $this->connection->fetchAssociative(
            'SELECT name, active, provider_technical_name FROM payment_account WHERE id = :id FOR UPDATE',
            ['id' => $transfer['account_id']],
        );
        if ($account === false || $account['provider_technical_name'] !== $transfer['provider'] || ($requirePayoutEligibility && !(bool) $account['active'])) {
            throw PaymentTransferApprovalException::blocked('payment_account_unavailable');
        }
        $metadata = $transfer['metadata'] === null ? null : json_decode($transfer['metadata'], associative: true, flags: \JSON_THROW_ON_ERROR);
        $snapshot = [
            'paymentAppId' => Uuid::fromBytesToHex($transfer['payment_app_id']),
            'accountId' => Uuid::fromBytesToHex($transfer['account_id']),
            'recipientId' => Uuid::fromBytesToHex($transfer['recipient_id']),
            'outNo' => $transfer['out_no'],
            'provider' => $transfer['provider'],
            'channel' => $transfer['channel'],
            'amount' => (int) $transfer['amount'],
            'currency' => $transfer['currency'],
            'channelParams' => $transfer['channel_params'] === null ? null : json_decode($transfer['channel_params'], associative: true, flags: \JSON_THROW_ON_ERROR),
            'reason' => $metadata['note'] ?? null,
            'recipient' => [
                'id' => Uuid::fromBytesToHex($recipient['id']),
                'paymentAppId' => Uuid::fromBytesToHex($recipient['payment_app_id']),
                'provider' => $recipient['provider'],
                'identityType' => $recipient['identity_type'],
                'identityValue' => $recipient['identity_value'],
                'identityHash' => $recipient['identity_hash'],
                'holderName' => $recipient['holder_name'],
                'providerAccountId' => $recipient['provider_account_id'],
                'bankInfo' => $recipient['bank_info'] === null ? null : json_decode($recipient['bank_info'], associative: true, flags: \JSON_THROW_ON_ERROR),
                'onboardingStatus' => $recipient['onboarding_status'],
                'payoutEnabled' => (bool) $recipient['payout_enabled'],
            ],
        ];

        return [
            'state' => $transfer['state'],
            'submitAttempts' => (int) $transfer['submit_attempts'],
            'paymentAccountLabel' => $account['name'],
            'snapshot' => $snapshot,
        ];
    }

    /**
     * @param array<string, mixed> $snapshot
     */
    public static function revision(array $snapshot): string
    {
        return Hasher::hash(json_encode($snapshot, \JSON_THROW_ON_ERROR), 'sha256');
    }

    /**
     * @param array<string, mixed> $snapshot
     */
    public function freeze(string $transferId, string $requestId, array $snapshot): void
    {
        $this->requests->create([['id' => $transferId, 'requestId' => $requestId, 'snapshot' => $snapshot]], Context::createDefaultContext());
    }
}
