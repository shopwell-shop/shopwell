<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\CanonicalJson;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class FormSubmissionDraftStore
{
    public function __construct(private readonly Connection $connection)
    {
    }

    /**
     * @return array{data: list<array{id: string, title: string, updatedAt: string}>, meta: array{total: int}}
     */
    public function search(string $ownerId, string $term, int $limit, int $offset): array
    {
        $where = 'owner_id = ?';
        $params = [Uuid::fromHexToBytes($ownerId)];
        if ($term !== '') {
            $where .= ' AND LOCATE(?, title) > 0';
            $params[] = $term;
        }
        $rows = $this->connection->fetchAllAssociative(
            \sprintf('SELECT id, title, updated_at FROM form_submission_draft WHERE %s ORDER BY updated_at DESC, id LIMIT %d OFFSET %d', $where, $limit, $offset),
            $params,
        );
        $data = [];
        foreach ($rows as $row) {
            $data[] = [
                'id' => Uuid::fromBytesToHex($row['id']),
                'title' => $row['title'],
                'updatedAt' => (new \DateTimeImmutable($row['updated_at'], new \DateTimeZone('UTC')))->format(\DATE_ATOM),
            ];
        }
        $total = (int) $this->connection->fetchOne('SELECT COUNT(*) FROM form_submission_draft WHERE ' . $where, $params);

        return ['data' => $data, 'meta' => ['total' => $total]];
    }

    /**
     * @return array{formKey: string, versionId: string, answers: string, revision: int}|null
     */
    public function find(string $id, string $ownerId): ?array
    {
        $row = $this->connection->fetchAssociative('SELECT form_key, version_id, answers, revision FROM form_submission_draft WHERE id = ? AND owner_id = ?', [Uuid::fromHexToBytes($id), Uuid::fromHexToBytes($ownerId)]);

        return $row === false ? null : ['formKey' => $row['form_key'], 'versionId' => Uuid::fromBytesToHex($row['version_id']), 'answers' => $row['answers'], 'revision' => (int) $row['revision']];
    }

    public function save(string $id, string $ownerId, string $formKey, string $versionId, string $title, #[\SensitiveParameter] \stdClass $answers, int $expectedRevision): int
    {
        $json = CanonicalJson::encode($answers);
        $identity = [Uuid::fromHexToBytes($id), Uuid::fromHexToBytes($ownerId), $formKey];
        $values = [Uuid::fromHexToBytes($versionId), $title, $json];
        if ($expectedRevision === 0) {
            try {
                $this->connection->executeStatement('INSERT INTO form_submission_draft (id, owner_id, form_key, version_id, title, answers, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(3))', [...$identity, ...$values]);

                return 1;
            } catch (UniqueConstraintViolationException) {
                // A retry after a lost response may already have saved these answers.
            }
        } else {
            $affected = $this->connection->executeStatement(
                'UPDATE form_submission_draft SET version_id = ?, title = ?, answers = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND owner_id = ? AND form_key = ? AND revision = ?',
                [...$values, ...$identity, $expectedRevision],
            );
            if ($affected === 1) {
                return $expectedRevision + 1;
            }
        }

        $saved = $this->find($id, $ownerId);
        if ($saved !== null && $saved['formKey'] === $formKey && $saved['revision'] === $expectedRevision + 1 && $saved['versionId'] === $versionId && $saved['answers'] === $json) {
            return $saved['revision'];
        }

        throw FormException::revisionConflict();
    }

    public function consume(string $id, string $ownerId, string $formKey, int $revision): void
    {
        $bytes = Uuid::fromHexToBytes($id);
        if ($revision === 0) {
            if ($this->connection->fetchOne('SELECT 1 FROM form_submission_draft WHERE id = ?', [$bytes]) !== false) {
                throw FormException::revisionConflict();
            }

            return;
        }
        $affected = $this->connection->delete('form_submission_draft', ['id' => $bytes, 'owner_id' => Uuid::fromHexToBytes($ownerId), 'form_key' => $formKey, 'revision' => $revision]);
        if ($affected !== 1) {
            throw FormException::revisionConflict();
        }
    }
}
