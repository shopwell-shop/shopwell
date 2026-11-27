<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\Log\Package;

/**
 * @final
 */
#[Package('framework')]
class PublishedFormRegistry
{
    /**
     * @var array<string, PublishedForm>
     */
    private readonly array $forms;

    /**
     * @internal
     *
     * @param iterable<PublishedForm> $releases
     */
    public function __construct(iterable $releases, private readonly ?FormReleaseStore $store = null)
    {
        $forms = [];
        foreach ($releases as $form) {
            if (isset($forms[$form->id])) {
                throw FormException::duplicateRelease($form->id);
            }
            $forms[$form->id] = $form;
        }
        $this->forms = $forms;
    }

    public function get(string $id): PublishedForm
    {
        return $this->forms[$id] ?? $this->store?->findRelease($id) ?? throw FormException::releaseNotFound($id);
    }
}
