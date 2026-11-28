<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeProvider;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeSpecification;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultHandler;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultHandlerProvider;
use Shopwell\Core\Framework\Form\FormReleaseStore;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

/**
 * @internal
 */
#[Package('framework')]
class PublishedFormEntryProvider implements ApprovalBusinessTypeProvider, ApprovalResultHandlerProvider
{
    private const TYPE_PREFIX = 'form:design-';

    public function __construct(private readonly FormReleaseStore $releases, private readonly EventDispatcherInterface $events)
    {
    }

    public function load(): array
    {
        $entries = [];
        foreach ($this->releases->releases() as $release) {
            $entries[] = $this->entry(self::TYPE_PREFIX . $release['id'], $release['revision'] . '.0.0', $release['form']);
        }

        return $entries;
    }

    public function findType(string $type, string $version): ?ApprovalBusinessTypeSpecification
    {
        $form = $this->findRelease($type, $version);

        return $form === null ? null : $this->entry($type, $version, $form);
    }

    public function findHandler(string $type, string $version): ?ApprovalResultHandler
    {
        return $this->findRelease($type, $version) === null ? null : new ApprovalFormResultHandler($type, $version, $this->events);
    }

    private function findRelease(string $type, string $version): ?PublishedForm
    {
        if (!str_starts_with($type, self::TYPE_PREFIX)) {
            return null;
        }
        $id = substr($type, \strlen(self::TYPE_PREFIX));
        if (!Uuid::isValid($id) || !preg_match('/^([1-9][0-9]{0,9})\.0\.0$/D', $version, $match)) {
            return null;
        }

        return $this->releases->findRelease(FormReleaseStore::releaseId($id, (int) $match[1]));
    }

    private function entry(string $type, string $version, PublishedForm $form): ApprovalBusinessTypeSpecification
    {
        return new ApprovalBusinessTypeSpecification($type, $version, '', $form->id, $form->schema, $form->title);
    }
}
