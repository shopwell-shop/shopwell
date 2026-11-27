<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\FormReleaseStore;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class FormDesignStore
{
    public function __construct(private readonly Connection $connection, private readonly FormDesignCompiler $compiler, private readonly FormReleaseStore $releases)
    {
    }

    /**
     * @param array<string, mixed> $design
     */
    public function save(string $id, int $expectedRevision, array $design): int
    {
        $revision = $expectedRevision + 1;
        $this->compiler->compile(FormReleaseStore::releaseId($id, $revision), $design);
        $values = ['id' => Uuid::fromHexToBytes($id), 'revision' => $revision, 'name' => $design['name'], 'design' => json_encode($design, \JSON_THROW_ON_ERROR)];
        if ($expectedRevision === 0) {
            try {
                $this->connection->executeStatement('INSERT INTO form_draft (id, revision, name, design, created_at) VALUES (:id, :revision, :name, :design, UTC_TIMESTAMP(3))', $values);
            } catch (UniqueConstraintViolationException) {
                throw FormException::revisionConflict();
            }
        } else {
            $affected = $this->connection->executeStatement(
                'UPDATE form_draft SET revision = :revision, name = :name, design = :design, updated_at = UTC_TIMESTAMP(3) WHERE id = :id AND revision = :expected',
                [...$values, 'expected' => $expectedRevision],
            );
            if ($affected === 0) {
                throw FormException::revisionConflict();
            }
        }

        return $revision;
    }

    public function publish(string $id, int $revision): PublishedForm
    {
        $bytes = Uuid::fromHexToBytes($id);

        return $this->connection->transactional(function () use ($bytes, $id, $revision): PublishedForm {
            $design = $this->connection->fetchOne('SELECT design FROM form_draft WHERE id = ? AND revision = ? FOR UPDATE', [$bytes, $revision]);
            if ($design === false) {
                throw FormException::revisionConflict();
            }
            $releaseId = FormReleaseStore::releaseId($id, $revision);
            $published = $this->releases->findRelease($releaseId);
            if ($published !== null) {
                return $published;
            }

            $form = $this->compiler->compile($releaseId, json_decode($design, true, flags: \JSON_THROW_ON_ERROR));
            $this->connection->executeStatement('INSERT INTO form_release (draft_id, revision, schema_json, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [$bytes, $revision, $form->schema]);

            $this->connection->update('form_draft', ['published_id' => $releaseId], ['id' => $bytes]);

            return $form;
        });
    }
}
