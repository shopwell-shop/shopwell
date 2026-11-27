<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Api;

use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignStore;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Routing\ApiRouteScope;
use Shopwell\Core\PlatformRequest;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

/**
 * @internal
 */
#[Package('framework')]
#[Route(defaults: [PlatformRequest::ATTRIBUTE_ROUTE_SCOPE => [ApiRouteScope::ID]])]
class FormDesignController
{
    public function __construct(private readonly FormDesignCatalog $catalog, private readonly FormDesignStore $store)
    {
    }

    #[Route(path: '/api/_action/form-design/catalog', name: 'api.action.form_design.catalog', defaults: [PlatformRequest::ATTRIBUTE_ACL => ['form_draft:read']], methods: ['GET'])]
    public function catalog(): JsonResponse
    {
        return new JsonResponse(['templates' => $this->catalog->templates(), 'controls' => $this->catalog->controls(), 'palette' => (object) $this->catalog->palette()]);
    }

    #[Route(path: '/api/_action/form-design/{id}/{revision}', name: 'api.action.form_design.save', requirements: ['id' => '[0-9a-f]{32}', 'revision' => '\d+'], defaults: [PlatformRequest::ATTRIBUTE_ACL => ['form_design:edit']], methods: ['PUT'])]
    public function save(string $id, int $revision, Request $request): JsonResponse
    {
        return new JsonResponse(['revision' => $this->store->save($id, $revision, $request->toArray())]);
    }

    #[Route(path: '/api/_action/form-design/{id}/{revision}/publish', name: 'api.action.form_design.publish', requirements: ['id' => '[0-9a-f]{32}', 'revision' => '[1-9]\d*'], defaults: [PlatformRequest::ATTRIBUTE_ACL => ['form_design:publish']], methods: ['POST'])]
    public function publish(string $id, int $revision): JsonResponse
    {
        return new JsonResponse(['releaseId' => $this->store->publish($id, $revision)->id]);
    }
}
